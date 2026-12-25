# Engineering Progress Log

Single source of truth tracking completed, active, and pending work.  
Never mark an item complete until implemented and verified.

---

## Current Status

- **Active Phase:** Phase 1 — Infrastructure & Engineering Foundation (**Unit 7 Done — Awaiting Approval for Unit 8**)
- **Baseline Commit:** `ea78b5e` (`main`)
- **Last Updated:** 2026-12-25

---

## Phase Checklist

| Phase | Name | Status | Notes |
|---|---|---|---|
| 0 | Comprehensive Audit & Planning | **Done** | All 8 `docs/engineering/*.md` files created. |
| 1 | Infrastructure & Engineering Foundation | **In Progress (Unit 7/10 Done)** | Units 1–7 verified locally; stopped before Unit 8 pending approval. |
| 2 | Backend Architecture & Security | Pending | Depends on Phase 1. |
| 3 | Database & Domain Architecture | Pending | Depends on Phase 2. |
| 4 | Core Issue Management | Pending | Depends on Phase 3. |
| 5 | Workspaces, Projects & Team Management | Pending | Depends on Phase 4. |
| 6 | Advanced UI/UX Transformation | Pending | Depends on Phases 4–5. |
| 7 | Advanced Issue Workflows | Pending | Depends on Phase 5. |
| 8 | Real-Time Collaboration | Pending | Depends on Phases 4–5. |
| 9 | AI Integration | Pending | Depends on Phase 7 (foundational models in Phase 3). |
| 10 | Mobile Application Feature Parity | Pending | Depends on Phases 2, 5. |
| 11 | Analytics & Reporting | Pending | Depends on Phases 4–5. |
| 12 | Testing & Quality Assurance | Pending | Incremental from Phase 1; full gate before Phase 13. |
| 13 | Deployment & Production Readiness | Pending | Depends on Phase 12. |
| 14 | Documentation & Final Engineering Review | Pending | Depends on Phase 13. |

---

## Completed Units

### 2026-12-25 — Phase 0: Comprehensive Audit & Planning
- Created all 8 `docs/engineering/*.md` baseline documents after full source audit.

### 2026-12-25 — Phase 1 Pre-Flight & Units 1–5
- Pre-flight: redacted `SEC-14`, audited PRs `#19`/`#20`/`#23` (untouched), evaluated ADR-004 & ADR-010.
- Unit 1: missing direct deps added, `@types/express` aligned to `^4.17.21`, npm 12 blocked scripts reviewed (none approved).
- Unit 2: CommonJS `dist/` builds for `shared`, `database`, `api` via Turborepo `^build`; `apps/api` runs `node dist/main.js`.
- Unit 3: explicit `@Inject` + `getAllAndOverride` on `PoliciesGuard`, deduplicated `CaslModule`, `enableShutdownHooks()`, `GET /api/db-check` uses `SELECT 1` + sanitized error.
- Unit 4: Zod v4 env validation (`apps/api/src/common/env.ts`, lazy `apps/web/src/lib/env.ts`), removed hardcoded JWT fallback (`SEC-05`), removed raw cookie/query logging (`SEC-03`, `SEC-32`), added 4 `.env.example` templates.
- Unit 5: Repaired `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, and `.github/workflows/publish-images.yml`; validated all 3 with `node_modules/yaml` and local CI-parity checks.

### 2026-12-25 — Phase 1, Unit 6: Docker Infrastructure, Multi-Stage Builds, and Local Compose
- Created root `Dockerfile` (`api` and `web` non-root targets), `.dockerignore`, local `docker-compose.yml` (Postgres 16, `api`, `web`), and `.env.docker.example`; wired `target: web` / `target: api` into `publish-images.yml` (publishing still gated on `ENABLE_IMAGE_PUBLISH=true`). Verified builds, healthchecks, DNS, and volume persistence locally.

### 2026-12-25 — Phase 1, Unit 7: Seed Script Repair and Data-Safety Hardening
- Created [`packages/database/scripts/seed-lib.ts`](file:///home/antigravity/Furkan-Jemil/issue-tracker-webapp/packages/database/scripts/seed-lib.ts) with `assertNotProduction()`, `requireEnv()`, `validatePasswordStrength()`, transactional `ensureSeedUser()` (lookup on `User.email`, `bcryptjs` hash, never overwrites existing password/role), transactional `ensureSeedIssue()` (lookup-and-create on `(title, createdBy)`), and `seedPermissions()` (`upsert` on `role_action_subject`).
- Repaired syntax error in `seed-everything.ts` (line 240–241), removed all `deleteMany` calls, removed hardcoded personal email and hardcoded test passwords, removed broken `apps/web/src/lib/auth` imports across `seed-everything.ts` and `seed-test-users.ts`, and stopped `create-admin-user.ts` from overwriting existing accounts or printing misleading messages.
- Added `test`, `seed`, and `seed:admin` scripts to `packages/database/package.json` and documented `SEED_TEST_PASSWORD` in `packages/database/.env.example`.
- Verified via non-destructive mocked unit tests (`packages/database/scripts/seed.spec.ts`: **7/7 PASS**, plus CLI `NODE_ENV=production` subprocess guard check), `tsc --noEmit` on all 6 seed/test files, `turbo run typecheck` (**5/5 PASS**), and `turbo run build --filter=@workspace/database --filter=@workspace/api` (**3/3 PASS**).
- *(No seed script was executed against any real or Docker PostgreSQL database; database-backed integration verification awaits Unit 8 migrations.)*

---

## Open Decisions / Blockers Requiring User Input

1. **Approve starting Phase 1 — Unit 8** (establish safe baseline Prisma migration strategy — requires confirming existing live database state first).
2. **Existing database state (required before Unit 8 — Prisma baseline migration):** Confirm whether a live PostgreSQL DB already contains tables/data.
3. **Credential status:** Confirm privately (do not paste secrets) whether credentials referenced in PRs `#19`/`#20` and old git history of `packages/database/scripts/` are active and need rotation on your end.
4. **Dependency vulnerability triage:** Decide whether to schedule a targeted upgrade unit in Phase 2 for `better-auth`, `next`, `@nestjs/platform-express` (and remove unused `next-auth`).
5. **GitHub PR housekeeping (deferred by user):** PRs `#19`, `#20`, `#23` and tracked `.idea/`, `.vscode/`, and `apps/api/public/uploads/*.png` remain untouched until approved.
