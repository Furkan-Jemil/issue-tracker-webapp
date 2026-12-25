# syntax=docker/dockerfile:1
# Multi-stage monorepo Dockerfile for Furkan Issue Tracker.
# Build targets:
#   - api: NestJS backend (apps/api/dist/main.js, port 4000)
#   - web: Next.js frontend (next start, port 3000)
#
# Respects Unit 1's install-script policy (--ignore-scripts).
# Uses pinned Node 22 (Debian Bookworm glibc) for Node 22.12+ require(esm)
# interoperability with better-auth / @better-auth/infra and native binaries.

# -----------------------------------------------------------------------------
# Base runtime (shared across build and production targets)
# -----------------------------------------------------------------------------
FROM node:22.23.5-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    TURBO_TELEMETRY_DISABLED=1

# -----------------------------------------------------------------------------
# Full workspace manifests + dependencies (cached layer)
# -----------------------------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json turbo.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/database/package.json packages/database/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/mobile/package.json apps/mobile/package.json
RUN npm ci --ignore-scripts

# -----------------------------------------------------------------------------
# Build shared workspace libraries (generates Prisma Client v7)
# -----------------------------------------------------------------------------
FROM deps AS builder-shared
COPY tsconfig.json ./
COPY packages/shared ./packages/shared
COPY packages/database ./packages/database
RUN npx turbo run build --filter=@workspace/shared --filter=@workspace/database

# -----------------------------------------------------------------------------
# Build NestJS API (apps/api -> apps/api/dist)
# -----------------------------------------------------------------------------
FROM builder-shared AS builder-api
COPY apps/api ./apps/api
RUN npx turbo run build --filter=@workspace/api

# -----------------------------------------------------------------------------
# Build Next.js Web (apps/web -> apps/web/.next)
# Note: API_PROXY_TARGET (non-secret URL) may be passed only if build-time
# rewrites to the API host are desired; never pass runtime secrets as build args.
# -----------------------------------------------------------------------------
FROM builder-shared AS builder-web
COPY apps/web ./apps/web
RUN cd apps/web && ../../node_modules/.bin/next build

# -----------------------------------------------------------------------------
# Production dependencies for API target (no devDependencies)
# -----------------------------------------------------------------------------
FROM base AS prod-deps-api
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/database/package.json packages/database/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/mobile/package.json apps/mobile/package.json
RUN npm ci --omit=dev --ignore-scripts \
      --workspace=@workspace/api \
      --workspace=@workspace/database \
      --workspace=@workspace/shared

# -----------------------------------------------------------------------------
# Production dependencies for Web target (no devDependencies)
# -----------------------------------------------------------------------------
FROM base AS prod-deps-web
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/database/package.json packages/database/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/mobile/package.json apps/mobile/package.json
RUN npm ci --omit=dev --ignore-scripts \
      --workspace=@workspace/web \
      --workspace=@workspace/database \
      --workspace=@workspace/shared

# -----------------------------------------------------------------------------
# Target 1: api (NestJS production runtime)
# -----------------------------------------------------------------------------
FROM base AS api
ENV NODE_ENV=production \
    PORT=4000 \
    HOST=0.0.0.0

COPY --from=prod-deps-api --chown=node:node /app/node_modules ./node_modules
COPY --from=builder-shared --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder-shared --chown=node:node /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --chown=node:node package.json ./package.json
COPY --from=builder-shared --chown=node:node /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder-shared --chown=node:node /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder-shared --chown=node:node /app/packages/database/package.json ./packages/database/package.json
COPY --from=builder-shared --chown=node:node /app/packages/database/dist ./packages/database/dist
COPY --from=builder-api --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder-api --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=prod-deps-api --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules

USER node
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:4000/health', r => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"
CMD ["node", "dist/main.js"]

# -----------------------------------------------------------------------------
# Target 2: web (Next.js production runtime)
# -----------------------------------------------------------------------------
FROM base AS web
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0

COPY --from=prod-deps-web --chown=node:node /app/node_modules ./node_modules
COPY --from=builder-shared --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder-shared --chown=node:node /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --chown=node:node package.json ./package.json
COPY --from=builder-shared --chown=node:node /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder-shared --chown=node:node /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder-shared --chown=node:node /app/packages/database/package.json ./packages/database/package.json
COPY --from=builder-shared --chown=node:node /app/packages/database/dist ./packages/database/dist
COPY --from=builder-web --chown=node:node /app/apps/web/package.json ./apps/web/package.json
COPY --from=builder-web --chown=node:node /app/apps/web/next.config.ts ./apps/web/next.config.ts
COPY --from=builder-web --chown=node:node /app/apps/web/public ./apps/web/public
COPY --from=builder-web --chown=node:node /app/apps/web/.next ./apps/web/.next
RUN mkdir -p /app/apps/web/.next/cache && chown -R node:node /app/apps/web/.next/cache

USER node
WORKDIR /app/apps/web
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:3000/login', r => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"
CMD ["node", "../../node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
