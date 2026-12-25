# Master Roadmap — Furkan Issue Tracker

**Audit Baseline:** 2026-12-25 (`ea78b5e` on `main`)  
**Approach:** Incremental, phase-gated delivery. No phase begins until the previous phase meets its acceptance criteria and is approved.

---

## Phase Dependency Graph

```mermaid
flowchart TD
  P0["Phase 0: Audit & Planning (Complete)"] --> P1["Phase 1: Infrastructure & Foundation"]
  P1 --> P2["Phase 2: Backend Authority & Security"]
  P2 --> P3["Phase 3: Database & Domain Architecture"]
  P3 --> P4["Phase 4: Core Issue Management"]
  P4 --> P5["Phase 5: Workspaces, Projects & Teams"]
  P4 --> P6["Phase 6: UI/UX Transformation"]
  P5 --> P6
  P5 --> P7["Phase 7: Advanced Issue Workflows"]
  P4 --> P8["Phase 8: Real-Time Collaboration"]
  P5 --> P8
  P7 --> P9["Phase 9: AI Integration"]
  P2 --> P10["Phase 10: Mobile Feature Parity"]
  P5 --> P10
  P4 --> P11["Phase 11: Analytics & Reporting"]
  P5 --> P11
  P1 --> P12["Phase 12: Testing & QA Hardening"]
  P10 --> P12
  P9 --> P12
  P11 --> P12
  P12 --> P13["Phase 13: Deployment & Production Readiness"]
  P13 --> P14["Phase 14: Documentation & Final Audit"]
```

---

## Prioritized Phase Breakdown

### Phase 0 — Comprehensive Audit & Planning (`COMPLETE — Pending Approval`)
- Revalidated prior audit against full source code across `apps/web`, `apps/api`, `apps/mobile`, `packages/database`, `packages/shared`, CI/CD, and GitHub PRs/issues.
- Produced all 8 source-of-truth documents under `docs/engineering/`.

### Phase 1 — Infrastructure & Engineering Foundation (`CRITICAL — Next`)
- **Goal:** Green installs, real builds, valid CI, safe DB baseline, consistent tooling.
- **Key Deliverables:**
  - Fix `.github/workflows/ci.yml` (remove duplicate YAML doc), `deploy.yml` (remove invalid job-level `secrets` `if:`), and `publish-images.yml` (add multi-stage `Dockerfile` for `apps/api` and/or `apps/web`, plus `docker-compose.yml` for local dev).
  - Fix `apps/api/package.json` `build` to emit compiled `dist/` (`nest build` / `tsc`) and run `node dist/main.js` in prod; add `@Inject(...)` on `PoliciesGuard` (`SEC-06`, `TD-04`).
  - Standardize env validation (Zod env schema in `apps/api` & `apps/web`, fail fast on missing secrets — fixes `SEC-05` fallback), add `.env.example` files.
  - Resolve dependency hygiene: declare `@casl/ability`, `jose`, `dotenv`, `bcryptjs`; align Zod v4 across monorepo (verify RN compatibility); align `@types/express` to v4 for Nest 10; remove unused `next-auth`, `recharts`, `casl`, `@casl/react`; verify `typescript ~6.0.3` in mobile (`TD-12`, `TD-20`).
  - Add `lint`, `typecheck`, `test`, and `clean` scripts across workspaces; standardize ESLint/Prettier and strict TS flags (`TD-14`, `TD-16`).
  - Fix `seed-everything.ts` syntax error & remove hardcoded personal credentials/destructive wipes; fix `create-admin-user.ts` misleading log; remove `update-imports.js`; fix `http-auth-smoke.ts` paths; create baseline Prisma migration `0001_init` (`TD-05`, `TD-06`, `TD-31`).
  - Git hygiene plan (requires your approval): close PRs #19/#20, triage misnamed PR #23, untrack `.idea/`, `.vscode/`, `apps/api/public/uploads/*.png` (`TD-15`, `SEC-34`).
- **Acceptance Criteria:** `npm ci`, `prisma generate`, `tsc --noEmit`, `build`, `lint`, and unit tests pass locally and in GitHub Actions; `apps/api` boots from `dist/main.js` and passes `/health` and `/api/health`.

### Phase 2 — Backend Architecture & Security (`CRITICAL`)
- **Goal:** Make `apps/api` the single secure, authoritative backend and eliminate all CRITICAL/HIGH security vulnerabilities.
- **Key Deliverables:**
  - Fix `SEC-01` (upload extension allowlist, path containment, remove local disk fallback in prod & DB `data:` URLs, private object storage).
  - Fix `SEC-02` (shared `SafeHttpUrlSchema` rejecting `javascript:`/`data:` in API, web, and mobile).
  - Fix `SEC-03` (remove raw session cookie logging; structured logger with redaction).
  - Fix `SEC-04` (close IDOR on Next `GET /api/issues-mobile` + remove password hash loading).
  - Fix `SEC-05`/`SEC-07`/`SEC-08`/`SEC-09`/`SEC-10`/`SEC-11`/`SEC-12`/`SEC-13`/`SEC-16`/`SEC-17`/`SEC-18`/`SEC-19`/`SEC-20`: unified Better Auth session strategy (no custom HS256 JWT bypass, `__Secure-` cookie support, revocation on logout), strict auth rate limits (Redis-ready), allowlisted sign-up DTO, DB-driven CASL in `apps/api`, transactional last-admin & status-transition guards, safe `GET /api/db-check`, bounded body limits, `helmet`, strict prod CORS, `trust proxy`, `enableShutdownHooks()`.
  - Port missing routes to `apps/api`: `PATCH /api/users/profile`, `POST /api/issues`, `GET /api/issues/search`, `GET /api/audit-log/export` (or unify on `/api/admin/export`), and `/api/notifications/stream`.
  - Add `/api/v1` versioning plan, Swagger/OpenAPI docs, unified error envelope (`P2002`/`P2003`/`P2023` safe mapping, `res.headersSent` guard), audit logging on role changes & issue deletes.
  - Validate parity behind `API_PROXY_TARGET` before removing Hono (`apps/web/server/*`), duplicate Next API routes, `vercel-entry.ts`, `api/index.js`, and dead `proxy.ts`.
- **Acceptance Criteria:** Zero CRITICAL/HIGH findings open in `SECURITY_AUDIT.md`; web & mobile pass integration tests exclusively against `apps/api`.

### Phase 3 — Database & Domain Architecture (`HIGH`)
- **Goal:** Prepare schema for multi-workspace/project growth and integrity.
- **Key Deliverables:**
  - Design non-destructive migrations for: `Workspace`, `WorkspaceMember`, `Project`, `ProjectMember`, `Team`, `TeamMember`, `Invitation`, `Label`, `IssueLabel`, `IssueRelation` (duplicates/blocks/relates), `Watcher`, `SavedView`, human-readable issue key (`projectKey + sequence`), `archivedAt`, `dueDate`, and `AiWorkspaceConfig`/`AiUsageLog`/`AiSuggestion`.
  - Fix `IssueHistory` retention (`onDelete: SetNull` on nullable `issueId` or separate immutable `AuditEvent` table so deleting issues cannot erase audit logs or `ADMIN_EXPORT` rows).
  - Add composite indexes, cursor/offset pagination standards, and backfill migration for existing single-tenant records into a default Workspace + Project.
- **Acceptance Criteria:** Migrations run cleanly forward on fresh DB and copy of existing data; query plans reviewed for hot paths.

### Phase 4 — Core Issue Management (`HIGH`)
- **Goal:** Rock-solid end-to-end issue lifecycle with zero web/API bugs.
- **Key Deliverables:**
  - Fix all live web bugs (`members/layout.tsx` 404 redirect, `/tasks/[task-id]` assignee access, `/register` `NEXT_REDIRECT`, `/tasks` pagination dropping filters, `/admin/audit-log` filtered count + `UPDATED` filter + `encodeURIComponent`, `notifications` debounced PATCH loss on unmount).
  - Server-side pagination, sorting, search, and multi-filtering across web, API, and mobile.
  - Issue archive/restore, labels, due dates, human-readable issue keys, assignee existence validation, comment edit/delete/pagination, attachment deletion on storage + DB.
  - Fix `dashboard/page.tsx` vs `/api/dashboard/stats` scoping drift and `trendLabel` accuracy.
- **Acceptance Criteria:** Complete CRUD + search/filter/bulk actions verified via API + E2E tests.

### Phase 5 — Workspaces, Projects & Team Management (`HIGH`)
- **Goal:** Full multi-tenant organizational model with airtight isolation.
- **Key Deliverables:**
  - Workspace creation/settings, Project CRUD & settings, Team CRUD, Email invitations (`Verification` flow), workspace/project-scoped role assignment, member profiles.
  - Strict tenant-isolation tests verifying zero cross-workspace/cross-project leakage on every endpoint (issues, comments, attachments, notifications, audit logs, exports).
- **Acceptance Criteria:** Multi-workspace isolation test suite passes 100%.

### Phase 6 — Advanced UI/UX Transformation (`MEDIUM`)
- **Goal:** Cohesive, accessible, responsive enterprise SaaS design system.
- **Key Deliverables:**
  - Unify design tokens (fix `fontSize.base` conflict, invalid `h-4.5 w-4.5`, `--brand-*` dark tokens), fix all 4 dark-mode color bugs.
  - Responsive mobile navigation drawer (replace permanent `w-24` offset), mount and harden `command-palette.tsx` (focus trap, role-filtered nav, Cmd+K/`?` hotkey fix).
  - Add `error.tsx`, `global-error.tsx`, `not-found.tsx`, missing `loading.tsx` skeletons.
  - Remove dead/duplicate components (`task-semantic-badge.tsx`, `main-nav.tsx`, unused UI files) after confirmation.
  - Accessibility pass (`members` nested interactive `<TableRow>`, `<a>` `disabled`, `aria-describedby`, skip link).
  - Unify date formatting (user/workspace timezone instead of mixed `UTC+3`/UTC).
- **Acceptance Criteria:** Zero a11y critical issues, clean light/dark themes across all viewports (375px–1440px).

### Phase 7 — Advanced Issue Workflows (`MEDIUM`)
- **Goal:** Team-configurable issue lifecycle & collaboration rules.
- **Key Deliverables:**
  - Configurable statuses & transition rules per project (server-enforced), watchers/subscribers, `@mentions`, issue linking & dependencies, duplicate marking, saved filters/views, auto-assignment rules, custom fields (only where justified).

### Phase 8 — Real-Time Collaboration (`MEDIUM`)
- **Goal:** Multi-instance-safe live updates.
- **Key Deliverables:**
  - WebSocket/SSE gateway on `apps/api` backed by Redis Pub/Sub (replacing in-process `EventEmitter`).
  - Live updates for comments, status changes, assignments, notifications, unread counts, reconnection with backoff, event deduplication, and offline resilience.

### Phase 9 — AI Integration (`MEDIUM — High Product Differentiator`)
- Execute `AI_ROADMAP.md` incrementally: provider abstraction → Issue Assistant → Classification → Bug Analysis → Summarization → Duplicate Detection (`pgvector`) → NL Search → Project Intelligence.

### Phase 10 — Mobile Application Feature Parity (`MEDIUM`)
- **Goal:** Reliable, secure Expo client matching essential web features.
- **Key Deliverables:**
  - Fix all mobile bugs (`TD-11`, `TD-27`, `SEC-15`, `SEC-27`): stop wiping cache on launch, stop logging out on offline errors, fix 401 stale closure, clear cached data on logout, remove plaintext AsyncStorage token fallback (prod), route everything through one typed API client (`@workspace/shared`), server-side pagination/search/filter, fix edit payload (`url`, attachment delete, UUID `assigneeId`), persist notification mark-one/delete, fix `AuditLog` tab gating & export, fix `ProfileScreen` `onBlur`, fix `ComparisonBars` crash, initialize `i18n`, remove/wire `AdminSettingsScreen`, add missing `app.json` plugins & dark `userInterfaceStyle`.
  - Add Expo push notifications and optional biometric lock (or remove unused deps).

### Phase 11 — Analytics & Reporting (`MEDIUM`)
- Replace 12 separate `count()` queries with indexed SQL aggregations / `groupBy`.
- Real DB-backed metrics with explicit date ranges: status/priority/severity distribution, open vs resolved, mean/median resolution time, team workload, overdue issues, project velocity/progress, CSV/JSON streaming exports with backpressure & formula-injection safety.

### Phase 12 — Testing & Quality Assurance (`ONGOING / GATE`)
- Comprehensive unit, integration, DB migration, auth/authz, cross-tenant isolation, upload security, Playwright E2E, mobile smoke/component, and AI evaluation tests — running in CI with coverage thresholds.

### Phase 13 — Deployment & Production Readiness (`HIGH`)
- Execute hosting recommendation (ADR-010): Vercel (`apps/web`), Railway/Fly/Render (`apps/api`), managed PostgreSQL with PITR backups, managed Redis, private S3/R2 object storage.
- Separate `dev` / `staging` / `prod` environments, automated migrations, OpenTelemetry + Sentry + structured logging, uptime/readiness alerts, documented rollback runbook.

### Phase 14 — Documentation & Final Engineering Review (`LOW`)
- Rewrite `README.md`, add API/DB/setup/deployment/testing/security/AI/mobile/contributing guides, close out engineering docs, run final end-to-end audit.
