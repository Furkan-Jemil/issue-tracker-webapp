# Architecture Decision Records (ADRs)

All major architectural and technical choices are tracked here. Statuses: `Proposed` | `Accepted` | `Superseded` | `Rejected`.

---

### ADR-001: NestJS (`apps/api`) as the Single Authoritative Backend
- **Status:** Accepted (Target — Pending Phase 2 Execution)
- **Context:** The repo currently maintains three overlapping API layers: NestJS (`apps/api`), legacy Hono (`apps/web/server`), and Next.js App Router API routes (`apps/web/src/app/api`). They already drift in authorization, scoping, validation, status codes, and upload security.
- **Decision:** Consolidate all REST/WebSocket APIs, business logic, auth handling, and file uploads into `apps/api` (NestJS). Keep `apps/web` strictly as a presentation/SSR layer. Deprecate and delete Hono + duplicate Next API routes **only after** NestJS reaches verified feature & test parity behind `API_PROXY_TARGET`.
- **Consequences:** Single security boundary, shared contract between web and mobile, zero duplicated fixes. Requires fixing `PoliciesGuard` DI and switching `apps/api` build to emit `dist/` first.

### ADR-002: Unified Better Auth Session Strategy (No Custom HS256 JWT Bypass)
- **Status:** Proposed (Phase 2)
- **Context:** `apps/web` `/login` mints custom HS256 JWTs (with hardcoded fallback secret), while `get-session`, `sign-out`, Hono, and NestJS expect Better Auth signed cookies or raw DB UUID tokens. This breaks logout revocation, cross-runtime auth, and production security.
- **Decision:** Standardize on one Better Auth session lifecycle backed by PostgreSQL `sessions` (with optional short-lived Redis session cache). Support HttpOnly cookies (both standard and `__Secure-` prefix) on web and Bearer tokens (`SecureStore` only) on mobile. Remove custom HS256 JWT signing and hardcoded secret fallbacks.
- **Consequences:** Immediate session revocation on logout/demotion/deletion, consistent auth across all clients, zero secret-fallback risk.

### ADR-003: Database-Driven CASL Authorization with Tenant Conditions
- **Status:** Proposed (Phase 2–3)
- **Context:** `apps/web` loads `Permission` rows from PostgreSQL (fail-closed in prod), whereas `apps/api` uses static hardcoded rules where `USER` and `TESTER` are identical.
- **Decision:** Move the DB-driven CASL loader into `apps/api` with short-TTL cache (invalidated on permission updates), fail-closed in production, and explicit workspace/project/ownership conditions enforced at the service query level.
- **Consequences:** Revoking a role/permission immediately takes effect across web and mobile; prevents cross-workspace data leakage.

### ADR-004: Unify on Zod v4 Across Monorepo (Investigated — Pending Verification)
- **Status:** Under Evaluation (Phase 1 Unit 1 / Unit 9)
- **Context:** Lockfile currently resolves:
  - Root / `apps/web` / `apps/api`: `zod@4.4.3`
  - `packages/shared` & `apps/mobile`: `zod@3.25.76` (nested `node_modules/zod`)
  - Runtime type friction confirmed: `apps/api/src/common/pipes/zod-validation.pipe.ts` uses a `ParsableSchema` shim, and `apps/api/src/modules/issues/dto/{create,update}-issue.dto.ts` call `z.infer` from Zod v4 on Zod v3 schemas.
- **Verified Callsite Audit:**
  - `packages/shared/index.ts` (1 file): uses `z.string().uuid()` and `z.string().url()` (deprecated compat methods in Zod v4 — prefer `z.uuid()` / `z.url()` + explicit `http:`/`https:` check).
  - `apps/mobile/src/context/AppContext.tsx` (1 file): uses `.passthrough()` (deprecated compat in Zod v4 — replace with `z.looseObject(...)`).
  - `apps/api/src/modules/issues/issues.controller.ts` & `apps/web/server/routes/issues.ts`: call `result.error.format()` (deprecated compat in Zod v4 — replace with `z.treeifyError(...)` later).
  - Zero `ZodError` `instanceof` checks found across the monorepo.
- **Expo / RN / Metro / TypeScript Results (Unit 1):**
  - `zod@4.4.3` runtime verified: `z.string().uuid()`, `z.string().url()`, `.passthrough()`, and `error.format()` all remain functional; `z.looseObject()` works cleanly. **Security note:** `z.string().url()` in Zod 4 still permits `"javascript:alert(1)"` (`SEC-02` requires explicit scheme refinement).
  - `zod@4.4.3/index.cjs` uses **zero** Node built-in modules and exposes `./index.js`, `./index.cjs`, `./v3`, and `./v4` exports.
  - Note: `@expo/cli@57.0.3` internally nests `zod@3.25.76` (build CLI only, not bundled into mobile runtime).
  - Baseline `tsc --noEmit` exits `0` in `apps/mobile` (`TS 6.0.3`) and `packages/shared`. Full Metro bundling of `zod@4.4.3` was **not** yet executed (direct `metro-resolver` smoke check lacked mock `getPackageForModule`).
  - **Recommendation:** Keep Zod v3 in `packages/shared` & `apps/mobile` for now; schedule a focused Zod v4 migration + real `expo export` bundle verification in Unit 9.
- **Consequences:** Single schema source of truth with zero cross-version type shims once verified.

### ADR-005: Compiled CommonJS `dist/` Output for `shared`, `database`, and `apps/api`
- **Status:** Accepted & Verified (Phase 1 Unit 2)
- **Context:** `apps/api/package.json` previously ran `tsc --noEmit` for `build` and executed `tsx src/main.ts` in production (esbuild strips `design:paramtypes`). Furthermore, `packages/database` and `packages/shared` exported raw `./index.ts` files, which plain `node dist/main.js` cannot load.
- **Decision:** Compile `packages/shared`, `packages/database`, and `apps/api` to CommonJS `dist/` via `tsc` (with `.d.ts`/`.d.ts.map`/`.js.map` on library packages and explicit `"exports"`), run `node dist/main.js` in production, and build in dependency order via Turborepo `^build`.
- **Module System Note:** All workspaces default to CommonJS (no `"type": "module"`). ESM-only dependencies (`better-auth`, `@better-auth/infra`) load cleanly via Node 22 `require(esm)` (matching `"engines": { "node": "22.x" }`).
- **Consequences:** Reliable decorator metadata, faster cold starts, zero `tsx` prod dependency, verified compatibility across Node, Next.js 15, and Expo 57 Metro. Keep explicit `@Inject(...)` on `PoliciesGuard` in Unit 3 as defense-in-depth (also protects `tsx watch` dev mode).

### ADR-006: Versioned Prisma Migrations Instead of `db push`
- **Status:** Proposed (Phase 1 Unit 8 — Requires DB State Confirmation)
- **Context:** `packages/database/prisma/` has zero migrations; schema changes rely on `prisma db push`.
- **Decision:** Never run `migrate reset` or destructive sync. First inspect whether any existing staging/production DB already has data/tables matching `schema.prisma`, then baseline `0001_init` (via `prisma migrate diff` + `prisma migrate resolve --applied` on existing DBs, and `prisma migrate deploy` on fresh DBs).
- **Consequences:** Auditable schema history, deterministic deploys, documented rollback/recovery strategy.

### ADR-007: Private Object Storage & Verified MIME Uploads
- **Status:** Proposed (Phase 2)
- **Context:** Current uploads use public ACLs, unsanitized user extensions (path traversal / stored XSS), local disk fallback (broken across containers/serverless), and DB base64 `data:` URL fallback.
- **Decision:** Standardize on private S3-compatible object storage (Cloudflare R2 or AWS S3) with pre-signed short-lived URLs, strict MIME + magic-byte validation, extension derived from verified MIME, and hard size limits enforced before buffering. Remove DB `data:` URL fallback and local disk writes in production.
- **Consequences:** Eliminates SEC-01/SEC-07/SEC-24 and makes horizontal scaling stateless.

### ADR-008: Provider-Agnostic AI Architecture with Human-in-the-Loop
- **Status:** Proposed (Phase 9)
- **Context:** AI features must add real engineering value without vendor lock-in, secret leakage, unauthorized data exfiltration, or silent destructive mutations.
- **Decision:** Implement an `AiProvider` adapter interface inside `apps/api/src/modules/ai/` supporting OpenAI-compatible endpoints (plus Gemini/Anthropic adapters), server-only credentials, Zod-validated structured outputs, per-workspace opt-in privacy toggle, usage/cost metering (`AiUsageLog`), and explicit user approval for every consequential action.
- **Consequences:** Safe, auditable, swappable AI stack with predictable spend.

### ADR-009: Real-Time Transport Backed by Redis Pub/Sub
- **Status:** Proposed (Phase 8)
- **Context:** `apps/web/src/lib/notificationBus.ts` uses an in-process `EventEmitter`, which cannot broadcast across multiple workers or serverless instances.
- **Decision:** Terminate real-time subscriptions (SSE or WebSockets via Socket.IO) on `apps/api` backed by Redis Pub/Sub. Share Redis for distributed rate limiting and short-TTL caching.
- **Consequences:** Works identically in single-container dev and multi-replica production.

### ADR-010: Hosting & Infrastructure Evaluation
- **Status:** Proposed (Evaluated — No Services Provisioned)
- **Context:** Repo carries partial configs for both Vercel (`apps/web/vercel.json`, root `vercel.json`, `vercel-entry.ts`) and Railway/Docker (`publish-images.yml`, `deploy.yml`, Railway PR bots `#19`/`#20`).

| Component | Options Compared | Technical Fit | Cost / Ops | Scalability & Maintainability |
|---|---|---|---|---|
| **Web (`apps/web`)** | **Vercel** vs Railway/Fly/Render container | Vercel is native for Next.js 15 App Router, ISR, edge/CDN caching, preview URLs. Container works too (zero vendor lock-in) but requires manual CDN/cache tuning. | Vercel Hobby/Pro low-ops (free for personal, ~$20/mo/seat Pro). Container cheaper at high bandwidth/team seats. | High. Vercel excels for DX & PR previews; Docker keeps web portable. |
| **API (`apps/api` NestJS)** | **Railway** vs **Fly.io** vs **Render** vs Vercel Functions | NestJS needs a **long-lived Node process** for WebSockets/SSE, streaming exports, uploads, and background workers. **Vercel Serverless is a poor fit** (stateless, body/time limits, no WS). Railway/Render have simplest Docker deploys; Fly.io adds multi-region & low latency (great near users incl. East Africa/EU) with slightly more CLI ops. | Railway (~$5–20/mo usage-based, great DX); Render ($7+/mo predictable starter/standard); Fly.io (~$5–15/mo VM-based, fine-grained control). | Good on all three; Railway/Render best for small teams, Fly.io strongest if multi-region/latency becomes critical. |
| **PostgreSQL** | **Neon** vs **Supabase** vs **Railway Postgres** vs **RDS** | All support Postgres 16 + Prisma 7 (`@prisma/adapter-pg`). Note `database-url.ts` already strips `channel_binding=require` (a Neon parameter — **signals repo likely already uses Neon or similar**). Neon gives branching + serverless scale; RDS gives enterprise compliance/PITR; Railway Postgres is co-located private-network simplicity. | Neon free/launch tiers low cost; Railway co-located avoids egress; RDS highest cost & ops overhead. | Neon/Supabase great early-to-mid; RDS when strict compliance/high scale hits. |
| **Redis** | **Upstash** vs **Railway Redis** vs **ElastiCache** | Needed in Phase 2/8 for distributed rate limiting, CASL cache, Pub/Sub, queues. Railway private Redis gives sub-ms persistent TCP connections for Socket.IO/BullMQ; Upstash excels for serverless/HTTP (pay-per-command) but persistent Pub/Sub/BullMQ commands can inflate cost. | Railway Redis (~$5/mo); Upstash free tier good for dev/low volume. | Railway/managed TCP Redis best paired with NestJS containers. |
| **Object Storage** | **Cloudflare R2** vs **AWS S3** vs **Vercel Blob** | Private bucket + pre-signed URLs via S3 API. **R2 eliminates egress fees** for screenshots/attachments and avoids vendor lock-in. Vercel Blob is simplest for Vercel-only apps but lacks the same granular private S3 policy maturity and charges egress. | R2 generous free tier (10 GB, \$0 egress); S3 standard low storage + egress fees. | R2/S3 scale indefinitely and work cleanly with any API host. |

- **Recommended Baseline Stack (No commitment yet):**
  - `apps/web`: **Vercel** (leverages existing `apps/web/vercel.json` + Next 15 previews)
  - `apps/api`: **Railway** (fastest path alongside existing Railway familiarity; Dockerized so moving to Fly.io/Render/ECS later is trivial)
  - PostgreSQL: **Neon** (managed Postgres with PITR/branching; verify current DB host first) or **Railway Postgres** (co-located private network)
  - Redis: **Railway Redis** (persistent TCP for rate limits, Pub/Sub, queues)
  - Object Storage: **Cloudflare R2** (private S3-compatible bucket, zero egress)
- **Consequences:** Workload-matched hosting with Docker portability for the API and zero hard lock-in. Confirm before Phase 13; do not provision anything in Phase 1.

---

## ADR-011: Multi-Stage `bookworm-slim` Containers & Local-Only Compose
- **Status:** Accepted (Phase 1 Unit 6)
- **Decision:**
  1. Use pinned `node:22.23.5-bookworm-slim` (glibc) for `api` (`node dist/main.js`) and `web` (`next start`) targets with `npm ci --omit=dev --ignore-scripts` and explicit `.prisma` + `@prisma/client` artifact copying.
  2. Keep `apps/web` on `next start` (without forcing `output: "standalone"`) for deterministic monorepo workspace resolution in Unit 6.
  3. Scope root `docker-compose.yml` strictly to local development (`build:` targets, `127.0.0.1` bindings, no auto-migrate/seed); keep production `image:` deployment in a future `docker-compose.prod.yml`.
- **Consequences:** Reproducible non-root (`USER node`) images compatible with Node 22 `require(esm)` and Prisma 7; `web` image is larger (`2.06GB`) than a standalone build and can be slimmed in Phase 13 if deploying `web` as a container instead of Vercel.
