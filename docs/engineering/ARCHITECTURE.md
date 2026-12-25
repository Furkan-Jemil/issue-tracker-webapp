# Architecture — Furkan Issue Tracker

**Status:** Phase 0 Baseline & Target Architecture  
**Last Updated:** 2026-12-25 (`ea78b5e`)

---

## 1. Current Architecture (As-Is)

Turborepo monorepo (`npm@10.8.2` workspaces: `apps/*`, `packages/*`) with **three overlapping API implementations** and **three incompatible session formats**.

```mermaid
flowchart TD
  WebUI["apps/web (Next.js 15.5.16 App Router)"]
  Mobile["apps/mobile (Expo 57 / RN 0.86)"]
  NextAPI["apps/web/src/app/api/* (Fallback Next Route Handlers)"]
  Hono["apps/web/server/* (Legacy Hono Server / vercel-entry.ts)"]
  NestAPI["apps/api (NestJS 10.4 Express — Migration Target)"]
  DB["PostgreSQL (via Prisma 7.6 + @prisma/adapter-pg)"]
  Blob["Vercel Blob / Local Disk / DB data: URLs"]

  WebUI -->|"RSC + Server Actions (HS256 JWT)"| DB
  WebUI -->|"fetch /api/* (API_PROXY_TARGET unset)"| NextAPI
  WebUI -.->|"rewrite when API_PROXY_TARGET set"| NestAPI
  Mobile -->|"EXPO_PUBLIC_API_URL (raw UUID Bearer)"| NestAPI
  Mobile -.->|"or Hono / Next API"| NextAPI
  Hono --> DB
  NextAPI --> DB
  NestAPI --> DB
  NextAPI --> Blob
  Hono --> Blob
  NestAPI --> Blob
```

### Workspace Inventory

| Package | Runtime / Key Deps | Purpose | Current Health |
|---|---|---|---|
| `apps/web` | Next `15.5.16`, React `19.2.4`, Tailwind `3.4`, Radix UI, Chart.js | Web UI + Server Actions + duplicate Next API routes + legacy Hono server | Functional core, auth/scoping drift, UI dark-mode/a11y gaps |
| `apps/api` | NestJS `10.4`, Express `4.22`, Better Auth `1.6`, Zod `4.4`, Node `22` (`dist/main.js`) | Intended single authoritative backend (`PORT \|\| 4000`) | Compiles to `dist/` & boots cleanly under both Node 22 and `tsx watch`; single global `APP_GUARD` chain (`SessionGuard → RateLimitGuard → RolesGuard → PoliciesGuard`) with explicit `@Inject` & `getAllAndOverride`; `enableShutdownHooks()` active; `GET /api/db-check` uses `SELECT 1` without disconnecting shared pool |
| `apps/mobile` | Expo `57`, RN `0.86`, React Navigation `7`, i18next, TS `6.0.3`, Zod `3.24` | iOS/Android client | All 13 screens wired to API; resolves `@workspace/shared` `dist/index.js`; auth/cache/edit/export/nav bugs remain |
| `packages/database` | Prisma `7.6`, `@prisma/adapter-pg`, `pg` | Schema, lazy Proxy Prisma client (`dist/`), URL sanitizer, scripts | Compiles to `dist/` cleanly; **zero migrations**, syntax error in `seed-everything.ts` |
| `packages/shared` | Zod `3.24`, `@casl/ability` | Issue schemas, static CASL fallback, status workflow, routes (`dist/`) | Compiles to `dist/` cleanly; Zod v3/v4 split vs `web`/`api`, stale route constants |

### Current Data Model (`packages/database/prisma/schema.prisma`)

11 models, 6 enums (`Role`, `IssueStatus`, `Priority`, `Severity`, `IssueType`, `HistoryEvent`):
- Auth & Authz: `User`, `Session`, `Account`, `Verification`, `Permission` (DB-backed CASL rules)
- Domain: `Issue` (`createdBy`, optional `assigneeId`, `url`, `sourceNotes`, `reportedAt`), `Screenshot`, `Attachment`, `Comment`, `IssueHistory`, `Notification`

**Structural Gaps for Target Product:**
- No `Workspace` / `Organization`, `Project`, `Team`, or `Membership` models (single flat tenant).
- No `Label`, `IssueRelation` / duplicate link, `Watcher`, `SavedView`, `CustomField`, or `AiUsageLog` / `AiSuggestion` models.
- `Issue` has UUID primary key only — no human-readable project-scoped key (e.g., `FJ-104`).
- `IssueHistory.issue` uses `onDelete: Cascade` (deleting an issue destroys audit history; `ADMIN_EXPORT` rows must hackily anchor to the oldest issue).

---

## 2. Target Architecture (To-Be)

One authoritative backend (`apps/api`), one auth/session lifecycle, one DB-driven permission engine, one shared contract package (aligned Zod version), and clean separation across clients.

```mermaid
flowchart LR
  Web["apps/web (Next.js App Router UI only)"]
  Mobile["apps/mobile (Expo / RN)"]
  API["apps/api (NestJS — Authoritative REST/WS API)"]
  Worker["Async Jobs / Queue (AI, Exports, Notifications)"]
  DB["PostgreSQL (Prisma Migrations)"]
  Redis["Redis (Rate Limit, Cache, Pub/Sub)"]
  Obj["S3-Compatible / Private Object Storage"]
  AI["Modular AI Provider Layer (OpenAI-compatible / Gemini / Anthropic)"]

  Web -->|"HTTPS + HttpOnly Cookie / BFF"| API
  Mobile -->|"HTTPS + Bearer Token (SecureStore)"| API
  API --> DB
  API --> Redis
  API --> Obj
  API --> Worker
  Worker --> AI
  Worker --> DB
  Worker --> Redis
  API -.->|"WebSocket / SSE via Redis Pub/Sub"| Web
  API -.->|"Push (Expo) + WS"| Mobile
```

### Layer Responsibilities

1. **`apps/web` (Presentation & Routing Only)**
   - Next.js App Router UI, design system, accessible components, SSR/RSC fetching from `apps/api` (no direct business mutations or duplicate auth/DB logic once migrated).
   - Remove `apps/web/server/` (Hono), `apps/web/src/app/api/*` business routes, `vercel-entry.ts`, `api/index.js`, and dead `proxy.ts` **only after** full parity verification on `apps/api`.
2. **`apps/api` (Authoritative Backend)**
   - NestJS compiled to `dist/` (`nest build` / `tsc`, **not** `tsx` in prod) with explicit DI metadata, `enableShutdownHooks()`, `helmet`, strict CORS, `trust proxy`, OpenAPI/Swagger, and `/api/v1` versioning (keeping unversioned aliases during transition if needed).
   - Feature modules: `auth`, `users`, `workspaces`, `projects`, `teams`, `issues`, `comments`, `uploads`, `notifications`, `audit-log`, `dashboard`, `admin`, `ai`, `realtime`, `health`.
   - Single **DB-driven CASL** ability loader with short-TTL cache, fail-closed in production, and workspace/project scoping conditions.
   - Structured JSON logging (Pino/Nest logger) with redaction for cookies/Authorization/PII, plus request correlation IDs.
3. **`apps/mobile` (Expo / React Native)**
   - Thin client consuming `apps/api` via one centralized API client (replacing dead `apiFetch.ts` and raw `fetch` calls).
   - Uses `@workspace/shared` for validation schemas, status workflow, and route definitions.
   - SecureStore-only token storage (no plaintext AsyncStorage fallback in production), offline-aware read cache cleared on logout, Expo push notifications.
4. **`packages/database`**
   - Single source of truth for Prisma schema, **versioned migrations**, safe/idempotent seed scripts (env-driven credentials), connection pooling with graceful drain, and single `normalizeDatabaseUrl()`.
   - Remove duplicate unused `zod-prisma-types` output unless explicitly adopted for Zod 4.
5. **`packages/shared`**
   - Unified **Zod v4** validation contracts (including safe `http(s)` URL schema), domain enums/constants, status workflow state machine, CASL types/fallback rules, API route builders, and shared DTO types.
   - Declares every dependency it imports (`zod`, `@casl/ability`).

### Cross-Cutting Architecture Decisions

- **Authentication & Sessions:** Single Better Auth session mechanism supporting **both** HttpOnly cookies (`better-auth.session_token` + `__Secure-better-auth.session_token` on web) and Bearer tokens (`sessions` table on mobile). Zero custom HS256 JWT bypass. Strict server-side revocation on logout and password/role changes.
- **Authorization:** Defense-in-depth — global `SessionGuard` → `RateLimitGuard` → `PoliciesGuard` (DB-driven CASL) → service-layer tenant/workspace/project/ownership scoping inside DB transactions where state transitions occur.
- **File Storage:** Private object storage (S3/R2 or Vercel Blob private equivalent) with pre-signed uploads/downloads, strict MIME + magic-byte validation, extension derived from verified MIME, no local disk writes in production, no base64 storage in PostgreSQL.
- **Real-Time:** WebSocket gateway (Socket.IO or native WS) or SSE backed by Redis Pub/Sub so multi-instance deployments stay coherent (replacing in-process `EventEmitter`).
- **AI Architecture:** Provider-agnostic `AiProvider` interface in `apps/api/src/modules/ai/` with structured JSON output validation (Zod), server-only secrets, per-workspace privacy toggle, rate/cost quotas, `AiUsageLog`, and explicit human-in-the-loop accept/reject for all consequential changes.
- **Observability:** `/health/live` (liveness, no DB) and `/health/ready` (readiness, safe `SELECT 1`), structured logs, OpenTelemetry-ready tracing hooks, error tracking (e.g., Sentry).

---

## 3. Cutover Strategy (Zero Big-Bang Rewrite)

1. Fix `apps/api` build (`dist/`), `PoliciesGuard` DI, auth parity, missing endpoints (`PATCH /api/users/profile`, `POST /api/issues`, `GET /api/issues/search`, `GET /api/audit-log/export`), upload security, and DB CASL.
2. Run integration & contract tests against `apps/api`.
3. Enable `API_PROXY_TARGET` on `apps/web` staging → verify web + mobile end-to-end against `apps/api` only.
4. Enable in production with instant rollback via env toggle.
5. Only after sustained green production runs, remove `apps/web/server/*`, duplicate `apps/web/src/app/api/*`, `vercel-entry.ts`, and `api/index.js`.

---

## 4. Environment Variable Inventory & Validation Boundaries (Unit 4)

Validation is workspace-scoped using Zod v4 in `apps/api/src/common/env.ts` (eager startup check in `main.ts`) and `apps/web/src/lib/env.ts` (lazy server-only check so `next build` requires zero runtime secrets). Templates live at `apps/api/.env.example`, `apps/web/.env.example`, `apps/mobile/.env.example`, and `packages/database/.env.example`.

| Variable | Consumer(s) | Scope | Required | Phase | Default | Secret? |
|---|---|---|---|---|---|---|
| `NODE_ENV` | `api`, `web` | Server | Optional | Runtime | `development` | No |
| `PORT` | `api`, legacy Hono | Server | Optional | Runtime | `4000` | No |
| `HOST` | `api`, legacy Hono | Server | Optional | Runtime | `0.0.0.0` | No |
| `DATABASE_URL` | `api`, `web`, `database` | Server / CLI | **Yes** | Runtime | None | **Yes** |
| `BETTER_AUTH_SECRET` | `api`, `web` | Server | **Yes** (or legacy alias) | Runtime | None (`min 32` in prod) | **Yes** |
| `AUTH_SECRET` / `NEXTAUTH_SECRET` | `api`, `web` | Server | Optional (legacy alias) | Runtime | None | **Yes** |
| `BETTER_AUTH_URL` | `api`, `web` | Server | **Prod only** | Runtime | None | No |
| `NEXTAUTH_URL` | `api`, `web` | Server | Optional (legacy alias) | Runtime | None | No |
| `BETTER_AUTH_TRUSTED_ORIGINS` | `api`, `web` | Server | Optional | Runtime | Localhost defaults | No |
| `BETTER_AUTH_API_KEY` | `api`, `web` | Server | Optional (`dash` plugin) | Runtime | None | **Yes** |
| `BETTER_AUTH_API_URL` / `BETTER_AUTH_KV_URL` | `api`, `web` | Server | Optional (`dash` plugin) | Runtime | None | No |
| `ALLOWED_ORIGINS` | `api`, legacy Hono | Server | Optional | Runtime | `localhost:3000` | No |
| `API_PROXY_TARGET` | `web` (`next.config.ts`) | Server | Optional | Build/Runtime | None | No |
| `NEXT_PUBLIC_APP_URL` | `api` (CORS), `web` | Public | Optional | Build/Runtime | None | No |
| `BLOB_READ_WRITE_TOKEN` | `api`, `web`, Hono | Server | Optional (dev) / Prod uploads | Runtime | None | **Yes** |
| `VERCEL` | `api`, `web`, Hono | Server | Platform-set | Runtime | None | No |
| `EXPO_PUBLIC_API_URL` | `mobile` | Public (bundled) | **Yes** (mobile app) | Build/Runtime | None | No |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | `database` scripts | CLI only | Script-dependent | CLI | `Admin` (name) | **Yes** (password) |

*(Note: `IS_HONO_SERVER` is set internally by `apps/web/server/env-setup.ts`, not user-configured.)*

---

## 5. CI/CD Workflow Boundaries (Unit 5)

| Workflow | Trigger | Permissions | Status |
|---|---|---|---|
| `.github/workflows/ci.yml` | `push` / `pull_request` on `main` | `contents: read` | Repaired & locally validated (Prisma validate, Turbo build, typechecks, pure API/web tests, API smoke check). DB-backed tests & `npm run lint` await Units 7–9 / Phase 12. |
| `.github/workflows/deploy.yml` | `push` on `main`, `workflow_dispatch` | `contents: read` | Repaired & locally validated (`environment: production`, step-level secret check, safe `envs:` quoting). Skips cleanly when `DEPLOY_*` secrets are unset. |
| `.github/workflows/publish-images.yml` | `push` on `main`/`v*`, `workflow_dispatch` | `contents: read` (`packages: write` on publish job only) | Repaired & wired to verified `web` and `api` targets in `./Dockerfile`. Remains **safely gated** on `vars.ENABLE_IMAGE_PUBLISH == 'true'`. |

**Remaining CI hardening:** Third-party actions use floating major tags (`@v3`/`@v4`/`@v6`/`@v0.1.9`); pin to commit SHAs in a dedicated security pass (latest releases observed via `gh api`: `checkout@v7.0.1`, `setup-node@v7.2.0`, `setup-qemu-action@v4.4.0`, `setup-buildx-action@v4.4.1`, `login-action@v4.8.0`, `build-push-action@v7.4.0`, `ssh-action@v1.2.5`).

---

## 6. Container Architecture & Local Compose Topology (Unit 6)

- **Multi-stage `Dockerfile` (`node:22.23.5-bookworm-slim`):**
  - `deps`: full workspace `npm ci --ignore-scripts`.
  - `builder-shared`: compiles `@workspace/shared` and `@workspace/database` (runs `prisma generate`).
  - `builder-api` / `builder-web`: compiles `@workspace/api` (`apps/api/dist`) and `@workspace/web` (`apps/web/.next`).
  - `prod-deps-api` / `prod-deps-web`: pruned production-only `node_modules` (`--omit=dev --ignore-scripts`).
  - **`api` target:** runs as `USER node` in `/app/apps/api`, `EXPOSE 4000`, `CMD ["node", "dist/main.js"]`, `HEALTHCHECK` on `http://127.0.0.1:4000/health`.
  - **`web` target:** runs as `USER node` in `/app/apps/web`, `EXPOSE 3000`, `CMD ["node", "../../node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]`, `HEALTHCHECK` on `http://127.0.0.1:3000/login`.
- **Local Compose (`docker-compose.yml` + `.env.docker.example`):**
  - Services: `postgres` (`postgres:16-bookworm`, named volume `postgres_data`), `api` (depends on `postgres` healthy), `web` (depends on `postgres` + `api` healthy, `INTERNAL_API_URL=http://api:4000`) on bridge network `app_net`.
  - All host port bindings are restricted to `127.0.0.1` (`5432`, `4000`, `3000`).
  - Safe local commands:
    - Start: `cp .env.docker.example .env.docker` (set local secret/password), then `docker compose --env-file .env.docker up --build -d`
    - Stop (preserving DB volume): `docker compose --env-file .env.docker down` (never use `-v` unless intentionally wiping local data).
  - **Production boundary:** `docker-compose.yml` uses local `build:` targets and is for local development only. `deploy.yml` runs `docker compose pull && docker compose up -d` on the remote host, which requires a separate `docker-compose.prod.yml` referencing GHCR `image:` tags and server-side env/TLS/migration setup.

---

## 7. Database Seed Execution Model & Safety Rules (Unit 7)

- **Commands:**
  - `npm run seed --workspace=@workspace/database` (or `npm run seed:master --workspace=web`): runs `packages/database/scripts/seed-everything.ts`.
  - `npm run seed:admin --workspace=@workspace/database`: runs `packages/database/scripts/create-admin-user.ts`.
  - `npm test --workspace=@workspace/database`: runs non-destructive mocked unit tests in `packages/database/scripts/seed.spec.ts`.
- **Required Environment Variables (names only):** `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (min 8 chars), `SEED_TEST_PASSWORD` (min 8 chars, required by `seed-everything.ts` and `seed-test-users.ts`), optional `ADMIN_NAME`.
- **Production Guard:** All seed entry points call `assertNotProduction()` and refuse to run when `NODE_ENV=production` (no bypass flag).
- **Idempotency & Preservation:**
  - `User` / `Account`: lookup by `User.email`; creates `User` + credential `Account` (bcrypt hash) inside `$transaction` only when absent. Existing users' passwords and roles are **never** overwritten or promoted.
  - `Permission`: `upsert` on `@@unique([role, action, subject])`.
  - `Issue` / `Attachment` / `Screenshot`: lookup-and-create on `(title, createdBy)` inside `$transaction` (schema lacks a unique key on `Issue.title + createdBy`, so single-writer dev seeding avoids duplicates without modifying the schema).
  - **Testing Limitation:** Unit 7 tests use an in-memory mock `SeedPrismaClient`; real PostgreSQL integration remains untested until Unit 8 establishes baseline migrations.
