# Technical Debt Register — Furkan Issue Tracker

**Audit Date:** 2026-12-25  
**Commit Audited:** `ea78b5e` (`main`)

---

## 1. Revalidation of Initial Repository Audit

Before cataloging technical debt, every claim from the earlier quick audit was checked directly against source code:

| Previous Claim | Verdict | Source-Verified Reality |
|---|---|---|
| 3 overlapping API layers (NestJS, Hono, Next API routes) | **Confirmed** | All three coexist (`apps/api/src/modules/*`, `apps/web/server/routes/*`, `apps/web/src/app/api/*`). |
| `apps/web/src/lib/auth/session.ts` has hardcoded JWT fallback secret | **Confirmed + Expanded** | Confirmed line 22. **Missed:** JWTs issued by `/login` are not accepted by `get-session`, `sign-out`, Hono, or NestJS, so logout cannot revoke DB sessions. |
| All 3 GitHub Actions workflows failing | **Confirmed + Root Causes Found** | `ci.yml` concatenates 2 YAML files without `---`; `deploy.yml` uses invalid job-level `if: ${{ secrets.DEPLOY_HOST != '' }}` (`jobs: []`); `publish-images.yml` targets missing `./Dockerfile`. |
| `packages/shared` missing `@casl/ability`; `jose` undeclared; Zod v3/v4 split; `next-auth` unused | **Confirmed + Expanded** | Also `recharts`, `@casl/react`, `casl` are unused in `apps/web`. `packages/database` omits `dotenv`, `bcryptjs`. `apps/mobile` has 6 unused deps and pins `typescript ~6.0.3` vs `^5.9.3`. |
| `apps/api` CASL uses static rules instead of DB `Permission` | **Confirmed + Worse** | **Missed CRITICAL:** `PoliciesGuard` lacks `@Inject(...)` decorators and crashes every request under `tsx` (esbuild). |
| `login-mobile` & `sign-in/email` lack rate limiting | **Confirmed + Expanded** | Also `/login`, `/register`, `sign-up/email`, Hono `auth.ts`, and NestJS `auth.handler.ts` lack rate limiting. |
| `README.md` outdated; `apps/web/vercel.json` vs root `vercel.json` | **Confirmed** | Also `vercel-entry.ts` and `api/index.js` still bundle Hono. |
| Initial PR #23 note (`Feat/nestjs backend migration`) | **Corrected (Misnamed PR)** | PR #23 contains **35 web UI & IDE files**, zero NestJS files. PRs #19/#20 touch stale `scripts/seed-everything.ts` with plaintext credentials. |
| Previous README claimed Recharts used, `docker-compose.yml`, phase docs exist | **Outdated / Inaccurate** | `recharts` has 0 imports; `Dockerfile`, `docker-compose.yml`, and phase docs are absent (ignored in `.gitignore`). |
| Initial pass missed major web/mobile/DB bugs | **Expanded Below** | Added upload traversal/XSS, cookie logging, IDOR in `GET /api/issues-mobile`, `members/layout.tsx` 404 redirect, `seed-everything.ts` syntax error, zero Prisma migrations, `apps/api` `tsc --noEmit` build bug, and mobile cache/offline bugs. |

---

## 2. CRITICAL Debt

| ID | Area | Issue | Evidence | Target Phase |
|---|---|---|---|---|
| TD-01 | CI/CD | **Resolved Locally (Unit 5 — Pending Remote Run):** Single valid YAML workflow with Turborepo build, typecheck, pure tests, and compiled API smoke test. | `.github/workflows/ci.yml` | Done (verify on push) |
| TD-02 | CI/CD | **Resolved Locally (Unit 5 — Pending Remote Run):** Removed invalid job-level `secrets` `if:`; added step-level check, `environment: production`, `concurrency`, safe `envs:`. | `.github/workflows/deploy.yml` | Done (verify on push) |
| TD-03 | CI/CD | **Resolved Locally (Unit 6 — Publishing Gated):** Root `./Dockerfile` (`api`, `web`) and `docker-compose.yml` built & verified; `publish-images.yml` targets wired and safely gated on `vars.ENABLE_IMAGE_PUBLISH == 'true'`. Note: `deploy.yml` still requires a server-side `docker-compose.prod.yml` referencing GHCR `image:` tags. | `.github/workflows/publish-images.yml`, `Dockerfile`, `.github/workflows/deploy.yml` | Phase 13 (prod compose) |
| TD-04 | API Build | **Resolved (Units 2–3):** `packages/shared`, `packages/database`, and `apps/api` emit `dist/`; `start`/`start:prod` run `node dist/main.js`; explicit `@Inject(...)` added to `PoliciesGuard` so `tsx watch` dev mode also works cleanly. | `apps/api/src/common/casl/policies.guard.ts:24-28` | Done |
| TD-05 | Database | **Zero Prisma migrations** exist under `packages/database/prisma/` (only `schema.prisma`, relying on `db push`). No rollback/migration history. | `packages/database/prisma/` | Phase 1 / Phase 3 |
| TD-06 | Seeding | **Resolved (Unit 7 — Mock-Verified):** Fixed `seed-everything.ts` syntax error, removed `deleteMany`, removed hardcoded/printed passwords, added `NODE_ENV=production` guard, and made `User`/`Issue`/`Permission` seeding idempotent. Remaining limitation: `Issue`/`Attachment`/`Screenshot` lack natural unique constraints in `schema.prisma`, so idempotency uses lookup-and-create on `(title, createdBy)`. | `packages/database/scripts/{seed-lib,seed-everything,create-admin-user,seed-test-users,seed-test-issues}.ts` | Done (DB integration in Unit 8+) |
| TD-07 | Auth | 3 incompatible session formats (HS256 JWT in Next `/login`, Better Auth signed cookies, raw DB UUID tokens). | `apps/web/src/lib/auth/session.ts`, `apps/api/src/common/auth/session.service.ts:86` | Phase 2 |

---

## 3. HIGH Debt

| ID | Area | Issue | Evidence | Target Phase |
|---|---|---|---|---|
| TD-08 | Architecture | Three competing API implementations (NestJS, Hono, Next API routes) with active behavioral drift on scoping, CASL, status codes (`400` vs `422`), comments, profile, and upload validation. | `apps/api/src/modules/*`, `apps/web/server/routes/*`, `apps/web/src/app/api/*` | Phase 2 |
| TD-09 | API Parity | Missing in `apps/api`: `PATCH /api/users/profile`, `POST /api/issues`, `GET /api/issues/search`, `GET /api/notifications/stream`, `POST /api/auth/login-mobile`. Missing everywhere: `GET /api/audit-log/export`. Missing in Next API: `PATCH /api/admin/users/[id]/role` vs mobile call mismatch. | `apps/api/src/modules/*`, `apps/mobile/src/screens/AuditLogScreen.tsx:134`, `AppContext.tsx:423,520` | Phase 2 |
| TD-10 | Web Bugs | Live functional bugs: `members/layout.tsx:13` redirects non-admins to `/issues` (404); `/tasks/[task-id]` blocks assignees from viewing assigned issues (`line 106-107`); `/register` swallows `NEXT_REDIRECT` inside `try/catch` (`lines 49-68`); `/tasks` pagination drops active filters; `/admin/audit-log` counts without `where` filter (`line 89`); `dashboard/page.tsx` vs `/api/dashboard/stats` scope mismatch. | `apps/web/src/app/(main)/**`, `apps/web/src/app/(auth)/register/page.tsx` | Phase 4 / Phase 6 |
| TD-11 | Mobile Bugs | `AppContext.tsx:116-126` wipes cached data & dashboard filters on every launch; offline startup error logs user out (`lines 129-147`); `handleUnauthorized` has stale `logout` closure (`lines 100-113`); `CreateTaskScreen` omits `url` on edit and drops removed attachments only locally; `NotificationScreen` mark-one/delete/clear are local-only; `AuditLogScreen` export hits nonexistent endpoint & discards response; `ComparisonBars.tsx` crashes if `data.length` grows; `i18n/index.ts` is never imported; `AdminSettingsScreen` is unreachable and uses wrong cache keys (`@cache_*`). | `apps/mobile/src/**` | Phase 10 |
| TD-12 | Dependencies | Zod split (`^3.24.1` in `shared`/`mobile` vs `^4.4.3` in `web`/`api`) causing type-level friction (`ParsableSchema` workaround and cross-version `z.infer` in `apps/api` DTOs); `typescript ~6.0.3` in mobile vs `^5.9.3` elsewhere; `@types/express: ^5` with NestJS 10 (Express 4); undeclared direct deps (`@casl/ability`, `jose`, `dotenv`, `bcryptjs`). | Package manifests across workspace | Phase 1 |
| TD-13 | Testing | `apps/web/tests/http-auth-smoke.test.ts:7` points to deleted `scripts/http-auth-smoke.ts`; `packages/database/scripts/http-auth-smoke.ts:3,85` has pre-monorepo imports; tests hit Hono instead of NestJS/Next; `apps/api/package.json` and `apps/mobile/package.json` have **zero** `test`/`lint` scripts; `filter-engine.spec.ts` is orphaned. | `apps/web/tests/*`, `packages/database/scripts/*`, `apps/api/package.json`, `apps/mobile/package.json` | Phase 1 / Phase 12 |
| TD-14 | Scripts | Root `package.json` defines `lint` and `clean` via Turbo, but no workspace package defines them. No root `test` or `typecheck` script. | `package.json`, workspace `package.json` files | Phase 1 |
| TD-15 | Git Hygiene | Open PRs #19/#20 stale & insecure; PR #23 misnamed; `.idea/*`, `.vscode/settings.json`, `api/index.js`, `public/index.html`, and `apps/api/public/uploads/*.png` tracked in git. | `git ls-files`, GitHub PRs | Phase 1 |

---

## 4. MEDIUM Debt

| ID | Area | Issue | Evidence | Target Phase |
|---|---|---|---|---|
| TD-16 | TypeScript | `apps/api/tsconfig.json` disables `noImplicitAny`, `strictBindCallApply`, `noFallthroughCasesInSwitch`. `packages/database/tsconfig.json` excludes `prisma.config.ts` and `scripts/**`. | `tsconfig.json` files | Phase 1 |
| TD-17 | Lifecycle | **Partially Resolved (Unit 3):** `app.enableShutdownHooks()` is now enabled in `apps/api/src/main.ts` so `PrismaService.onModuleDestroy()` fires once on shutdown. Remaining: `packages/database/index.ts` does not explicitly call `pool.end()` on shutdown (relies on `prisma.$disconnect()`). | `apps/api/src/main.ts:35`, `packages/database/index.ts` | Phase 2 |
| TD-18 | Error Handling | No `error.tsx`, `global-error.tsx`, or `not-found.tsx` in `apps/web/src/app/`. `dashboard/page.tsx:15` references a missing `loading.tsx`. `prisma-exception.filter.ts` does not map `P2003` / `P2023`. | `apps/web/src/app/**`, `apps/api/src/common/filters/prisma-exception.filter.ts` | Phase 2 / Phase 6 |
| TD-19 | Unused Code | Duplicate 541 KB `zod-prisma-types` output (`packages/database/server/lib/zod/index.ts` == `apps/web/server/lib/zod/index.ts`, 8,129 lines). Unused `apps/web` files (13 components/layouts incl. `command-palette.tsx`, `task-semantic-badge.tsx`, `fj-logo.tsx`, `main-nav.tsx`). Dead `apps/web/proxy.ts` (Next 16 file on Next 15). Dead `apps/mobile/src/utils/apiFetch.ts` and `TopAppBar`/`SwipeableRow`/`TaskTableView`. Dead `apps/api` `filter-engine.ts` (with broken `in:` string bug) and unused DTOs/guards (`RolesGuard` used 0 times). | See `ARCHITECTURE.md` | Phase 1–2 / Phase 6 |
| TD-20 | Unused Deps | `apps/web`: `recharts`, `next-auth`, `@casl/react`, `casl`. `apps/mobile`: `expo-local-authentication`, `expo-notifications`, `react-native-reanimated`, `react-native-worklets`, `@casl/ability`, `@workspace/shared`. | `apps/web/package.json`, `apps/mobile/package.json` | Phase 1 / Phase 10 |
| TD-21 | Duplication | `apps/web/src/lib/upload.ts` duplicated in `apps/web/server/routes/upload.ts` and `apps/api/.../upload.service.ts`; `normalizeDatabaseUrl` duplicated in 3 places with inconsistent missing-URL behavior; `STATUS_TRANSITIONS` duplicated in `tasks/[task-id]/actions.ts:22` and `TaskDetailScreen.tsx:24-29`; `formatDate` inconsistent (`UTC+3` EAT vs `UTC`). | Multiple files | Phase 2 / Phase 4 |
| TD-22 | Performance | Unbounded queries on `GET /api/users` and `GET /api/issues-mobile` (Nest/Hono/Next); `dashboard.service.ts` runs 12 `count()` queries + in-memory range scan instead of `groupBy`/SQL bucketing; client-side-only pagination/search/filter in `apps/mobile`. | `apps/api/src/modules/{users,issues,dashboard}/*`, `apps/mobile/src/screens/*` | Phase 3 / Phase 11 |
| TD-23 | Real-Time | `notificationBus.ts` uses in-process `EventEmitter` — breaks across multiple serverless/container instances. | `apps/web/src/lib/notificationBus.ts` | Phase 8 |
| TD-24 | UI/Dark Mode | Hardcoded light-only/dark-only colors in `members/page.tsx:194-195`, `notifications/page.tsx:270`, `tasks/page.tsx:297`, `tasks-form.tsx:232,240`; invalid Tailwind class `h-4.5 w-4.5`; `fontSize.base` 14px vs `body { font-size: 1rem }`; mobile sidebar fixed `w-24` with no drawer; `?` hotkey broken (`shift: false`). | `apps/web/src/**` | Phase 6 |
| TD-25 | API Design | No OpenAPI/Swagger, no API versioning (`/api/v1`), inconsistent validation response shapes, `dashboard` range mismatch (`all` vs `365d`), float `page` query bug (`Number(page)`). | `apps/api/src/**` | Phase 2 |
| TD-26 | `packages/shared` | `routes.ts` still references dead `/api/auth/login-mobile` and `/api/auth/[...nextauth]`. `tsconfig.json` only lists `index.ts`. | `packages/shared/*` | Phase 2 |
| TD-27 | Mobile Hygiene | `SettingsScreen` & `AdminSettingsScreen` hardcode `Version 2.4.1` vs `1.0.0`. `ProfileScreen` `onBlur` races Save tap and filters `auditLogs` by wrong property. `TasksListScreen` omits `CRITICAL`/`BLOCKER` options. `BottomTabBar` shows `AuditLog` only to non-admins and omits `Notifications` on phone. `expo-image-picker` / `document-picker` / etc. missing from `app.json` plugins. `useFonts` ignores `fontError`. | `apps/mobile/src/**`, `apps/mobile/app.json` | Phase 10 |

---

## 5. LOW Debt

| ID | Area | Issue | Target Phase |
|---|---|---|---|
| TD-28 | Docs | `README.md` describes pre-monorepo layout, missing files, and stale QA snapshots. `apps/web/server/README.md` obsolete. | Phase 14 (incremental) |
| TD-29 | Comments | Stale "deferred to Phase 4" comments in `notifications.controller.ts:22`, `users.controller.ts:7`; `apps/api/src/modules/issues/issues.controller.ts` double-checks guard/controller policies. | Phase 2 |
| TD-30 | Repo Config | `.gitignore` has unanchored `scripts/` line 73 and ignores local spec docs; root `vercel.json` is nearly empty alongside `apps/web/vercel.json`. | Phase 1 |
| TD-31 | Obsolete Scripts | `packages/database/scripts/update-imports.js` is a dangerous pre-monorepo codemod; `wait-for-db.js` ignores query params & fails to close clients on error; `create-admin-user.ts` overwrites password while claiming it preserved it. | Phase 1 |
| TD-32 | Mobile Cleanliness | Unused imports/styles/functions in `DashboardScreen`, `TasksListScreen`, `MembersScreen`, `metro.config.js`, `usePersistedState.ts`; `TrendLine` reserves 22px for absent x-axis labels. | Phase 10 |
| TD-33 | Accessibility | `members/page.tsx:235` nests links/menus inside clickable `<TableRow>`; `admin-audit-log/page.tsx:181,193` passes `disabled` to `<a>`; `register/page.tsx` missing `aria-describedby`; `layout.tsx:76-78` skip link wraps `<span>` inside `<a>` instead of `<Button asChild><a/>`. | Phase 6 |
| TD-34 | Generator / Docs | Running `prisma generate` causes `zod-prisma-types@3.3.11` to strip `import { z } from 'zod'` and downgrade `z.uuid()` → `z.string().uuid()` in `packages/database/server/lib/zod/index.ts` (emits `Error reading package.json` warning on root manifest lacking `dependencies`). Also `AGENTS.md` references `node_modules/next/dist/docs/` which does not exist in `next@15.5.16` (Next 16 mismatch, like `apps/web/proxy.ts`). | Phase 1 / Phase 2 |
