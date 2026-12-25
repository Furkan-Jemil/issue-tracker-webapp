# Security Audit — Furkan Issue Tracker

**Audit Date:** 2026-12-25  
**Scope:** `apps/web` (Next.js App Router + Server Actions + Hono `server/`), `apps/api` (NestJS), `apps/mobile` (Expo/RN), `packages/database`, `packages/shared`, GitHub Actions, Open PRs.  
**Commit Audited:** `ea78b5e` (`main`)

> [!CAUTION]
> Several **CRITICAL** and **HIGH** vulnerabilities are live on `main`. Do **not** deploy publicly or onboard real customer data until Phase 1 & Phase 2 remediations are verified.

Severity scale: **CRITICAL** (active compromise, auth/authz bypass, RCE/XSS/traversal, secret leakage, or total runtime failure), **HIGH** (significant exploit path or privilege/data risk), **MEDIUM** (defense-in-depth, race conditions, DoS, drift), **LOW** (hygiene, hardening, minor exposure).

---

## Summary Counts

| Severity | Count | Primary Categories |
|---|---|---|
| CRITICAL | 6 | Runtime/auth blockers, path traversal, stored XSS, cookie logging, IDOR |
| HIGH | 11 | Auth hardening, secret fallback, session revocation, upload validation, unauth DoS, pool teardown, stale PR credentials |
| MEDIUM | 14 | TOCTOU races, rate-limit spoofing/memory leak, CORS, PII overexposure, audit gaps, mobile security |
| LOW | 6 | Error detail exposure, unused insecure flags, URL scheme consistency |

### Dependency Vulnerability Snapshot (`npm audit`, 2026-12-25)
- **Total:** 63 (`2` low, `24` moderate, `31` high, `6` critical) — **not auto-fixed** in Phase 1 Unit 1 to avoid unreviewed major upgrades.
- **Critical:** `better-auth` (direct), `next` (direct), `next-auth` (direct, unused), `cross-spawn` (transitive), `proxy-addr` (transitive), `shell-quote` (transitive).
- **Direct High:** `@nestjs/platform-express` (and transitive `body-parser`, `multer`, `compression`, `@expo/cli`, `@prisma/config`, etc.).
- **Action:** Schedule targeted security dependency upgrades (and unused `next-auth` removal) in a dedicated reviewed unit.

### CI/CD Workflow Security Note (Unit 5)
- All 3 workflows enforce least-privilege `permissions: { contents: read }` (`packages: write` elevated only on the gated `publish-images` job), avoid `pull_request_target` and `secrets: inherit`, avoid direct expression interpolation inside shell scripts, and use `npm ci --ignore-scripts` in CI.
- **Remaining:** Actions still reference floating tags (incl. older `appleboy/ssh-action@v0.1.9`); pin third-party actions to verified commit SHAs when updating tags in a dedicated hardening pass.

### Container & Compose Security Note (Unit 6)
- Root `Dockerfile` uses pinned `node:22.23.5-bookworm-slim`, `npm ci --ignore-scripts`, multi-stage separation, and runs both `api` and `web` runtime containers as non-root `USER node` (`uid=1000`).
- `.dockerignore` excludes `.git`, `.github`, `**/node_modules`, `.env*`, keys, and certs; image inspection confirmed zero `.env*`/key files and zero `src/` directories in runtime images.
- Local `docker-compose.yml` binds host ports to `127.0.0.1` only and requires secrets via `${VAR:?...}` without hardcoded fallback values.

---

## CRITICAL Findings

### SEC-01 — Stored XSS & Path Traversal via Unsanitized File Extensions in Uploads
- **Files:**
  - `apps/api/src/modules/upload/upload.service.ts:112-116, 162-163, 277-279, 372-373`
  - `apps/web/src/app/api/upload/route.ts:178-180`
  - `apps/web/src/app/api/upload/base64/route.ts:89`
  - `apps/web/server/routes/upload.ts:244, 314`
  - `apps/web/src/lib/upload.ts:167`
- **Issue:** `extFromName(originalName)` only slices after `lastIndexOf('.')` with no allowlist, regex sanitization, or `path.resolve()` containment check before `fs.writeFile(path.join(UPLOAD_DIR, storedFilename), buffer)`.
  - Crafted filenames (e.g., `x.png/../../evil.js`) can traverse out of `UPLOAD_DIR`.
  - Arbitrary extensions (`.html`, `.svg`, `.js`) can be stored under `public/uploads/` and served inline → **Stored XSS**.
- **Remediation (Phase 2):** Derive extension strictly from verified MIME type via an explicit allowlist map (never from user filename), assert `path.resolve(target).startsWith(path.resolve(UPLOAD_DIR) + path.sep)`, move uploads out of `public/` into private object storage with signed URLs and `Content-Disposition: attachment` for non-images.

### SEC-02 — Stored XSS via Unvalidated URL Schemes (`javascript:`, `data:`)
- **Files:**
  - `packages/shared/index.ts:12` (`z.string().url()` permits `javascript:`/`data:`)
  - `apps/api/src/modules/issues/issues.controller.ts:29-34` (`UploadedFileSchema.url: z.string().min(1)`)
  - `apps/web/src/lib/issueValidation.ts:81, 135` (no URL scheme check on screenshot/attachment metadata)
  - `apps/web/src/app/(main)/tasks/[task-id]/page.tsx:243` (`<a href={issue.url}>`)
  - `apps/web/src/app/(main)/tasks/task-evidence-list.tsx:42, 96` (`<a href={screenshot.url}>`, `<a href={file.url}>`)
  - `apps/web/src/app/(main)/tasks/new/page.tsx` (Server Action skips URL scheme validation)
  - `apps/web/src/app/api/issues/route.ts` (skips URL scheme validation)
  - `apps/mobile/src/screens/TaskDetailScreen.tsx:238, 266` (`Linking.openURL(item.url)` without scheme check)
- **Remediation (Phase 2):** Introduce a shared `SafeHttpUrlSchema` (`http:` / `https:` only, or verified relative `/uploads/` path during transition) in `@workspace/shared`, enforce on API and Server Actions, and guard `<a href>` / `Linking.openURL` rendering.

### SEC-03 — Plaintext Session Cookie Logging to stdout — **RESOLVED (Phase 1 Unit 4)**
- **Files:**
  - `apps/api/src/modules/auth/auth.handler.ts`
  - `apps/web/server/routes/auth.ts`
  - `apps/api/src/common/auth/{session.guard,session.service}.ts`
  - `apps/web/server/middleware/session.ts`, `apps/web/server/lib/session.ts`
- **Resolution:** Removed all raw `Cookie` header and full URL query-string logs; replaced with safe `method`/`pathname`/`status` and error-category (`err.name`) logging; sanitized `authHandler` 500 response body. Guarded by static regression test in `apps/web/tests/env-and-auth-secret.test.ts`.

### SEC-04 — Missing Row-Level Authorization (IDOR) in Next.js `GET /api/issues-mobile`
- **Files:** `apps/web/src/app/api/issues-mobile/route.ts:39-54`
- **Issue:** Returns **every user's issues**, comments, creator/assignee emails, screenshots, and attachments to any authenticated user without scoping by `createdBy`/`assigneeId` (unlike Hono `server/routes/issues.ts:31-34` and NestJS `apps/api`). Also `getAuthUser` uses `include: { user: true }`, loading password hashes into memory.
- **Remediation (Phase 2):** Cut over to NestJS as the single authoritative backend with mandatory row-level scoping and explicit Prisma `select` projections; until cutover, patch the Next.js route.

### SEC-05 — Hardcoded Fallback JWT Secret & Non-Revocable Sessions — **Partially Resolved (Phase 1 Unit 4)**
- **Files:**
  - `apps/web/src/lib/env.ts` (new)
  - `apps/web/src/lib/auth/session.ts`
  - `apps/web/src/app/(auth)/login/page.tsx:80-97`
  - `apps/web/src/app/(main)/logout/page.tsx:21`
- **Resolved in Unit 4:** Completely removed the hardcoded fallback JWT secret (`getWebAuthSecret()` fails closed if `BETTER_AUTH_SECRET`, `AUTH_SECRET`, and `NEXTAUTH_SECRET` are all missing/whitespace). Moved secret lookup outside the JOSE `try/catch` for 3-segment tokens so missing-secret errors fail closed loudly.
- **Still Open (Phase 2):**
  1. HS256 JWT fast path skips DB session lookup (logged-out/demoted sessions remain valid up to 7 days).
  2. `/logout` calls `prisma.session.deleteMany({ where: { token } })` with the JWT cookie instead of the raw DB session row token.
  3. Standardize on one Better Auth session mechanism across Web, NestJS, and Mobile (`ADR-002`).

### SEC-06 — `PoliciesGuard` Missing `@Inject(...)` Runtime Crash (Denial of Service) — **RESOLVED (Phase 1 Unit 3)**
- **Files:** `apps/api/src/common/casl/policies.guard.ts:24-27`, `apps/api/src/common/casl/casl.module.ts`, `apps/api/src/common/common.module.ts:27`
- **Issue:** `apps/api` dev mode runs under `tsx` (esbuild), which strips `design:paramtypes`. `PoliciesGuard` lacked explicit `@Inject(...)` tokens, causing `TypeError` on every request.
- **Resolution:** Added `@Inject(Reflector)` and `@Inject(CaslAbilityFactory)`, switched to `getAllAndOverride([handler, class])`, removed duplicate `PoliciesGuard` provider/export from `CaslModule` (single global `APP_GUARD` in `CommonModule`), and added `policies.guard.spec.ts`. Verified on both `node apps/api/dist/main.js` and `tsx watch src/main.ts`.

---

## HIGH Findings

| ID | Issue | Locations | Remediation |
|---|---|---|---|
| SEC-07 | **Base64 Upload Size Bypass & Missing Magic-Byte Validation:** Client-declared `file.sizeBytes` is checked *before* decoding `file.content`; zero magic-byte validation on base64 uploads and multipart attachments; greedy regex `/^data:.+;base64,/` ReDoS risk. `text/plain`, `text/csv`, `application/json`, and ZIP/OLE2 branches trust `claimedMime`. | `apps/api/src/modules/upload/upload.service.ts:257-284, 353-382`; `apps/web/src/app/api/upload/base64/route.ts:69`; `apps/web/server/routes/upload.ts:222-249, 305`; `apps/web/src/lib/upload.ts:58-78` | Decode first with bounded payload limit, inspect `buffer.length`, verify magic bytes (and reject HTML/SVG disguised as text), replace greedy regex. |
| SEC-08 | **Unauthenticated 160 MB Raw Body Buffering (Memory DoS):** `express.raw({ limit: '160mb' })` runs globally on `/api/auth` and `/api/upload` before authentication. `auth.handler.ts:248` also calls `rawReq.text()` on up to 160 MB. | `apps/api/src/main.ts:27, 50-51`; `apps/api/src/modules/auth/auth.handler.ts:248` | Enforce auth before buffering large uploads; keep `/api/auth` limit small (e.g. `1mb`); stream multipart uploads with hard per-file/total caps. |
| SEC-09 | **Missing Rate Limiting on Auth Endpoints (Brute Force / Credential Stuffing):** Sibling routes `sign-in/email`, `login-mobile`, `sign-up/email` shadow the rate-limited `[...nextauth]` catch-all; Server Actions `/login`, `/register`, Hono `server/routes/auth.ts`, and NestJS `auth.handler.ts` have **zero** rate limiting. | `apps/web/src/app/api/auth/{sign-in/email,login-mobile,sign-up/email}/route.ts`; `apps/web/src/app/(auth)/{login,register}/page.tsx`; `apps/api/src/modules/auth/auth.handler.ts:29-144`; `apps/web/server/routes/auth.ts` | Enforce strict IP + account rate limits (Redis/shared store in prod) on all auth endpoints and Server Actions. |
| SEC-10 | **Raw `body` Forwarded to `auth.api.signUpEmail` (Mass Assignment / Role Injection Risk):** Client-selected `role` is sent from mobile `RegisterScreen.tsx:101-106` and raw `body` is passed straight into Better Auth without Zod allowlisting. | `apps/web/src/app/api/auth/sign-up/email/route.ts:19`; `apps/api/src/modules/auth/auth.handler.ts:134`; `apps/web/server/routes/auth.ts:115`; `apps/mobile/src/context/AppContext.tsx:182` | Strictly allowlist `{ name, email, password }` via Zod on sign-up; assign default role `USER` server-side only (or require admin/invite flow for elevated roles). |
| SEC-11 | **NestJS CASL Ignores Database `Permission` Table:** `CaslAbilityFactory` calls static `defineAbilitiesFor()` instead of reading DB `Permission` rows, so revoking permissions in DB has zero effect on `apps/api`. | `apps/api/src/common/casl/casl-ability.factory.ts:13-21`; `packages/shared/casl.ts:26-53` | Load DB-backed `Permission` rules with short TTL caching and fail-closed (`[]`) in production, matching `apps/web/src/lib/casl.ts`. |
| SEC-12 | **No Self-Demotion / Last-Admin Guard in Next.js Admin Endpoints & Server Action:** Unlike Hono/NestJS, Next.js `PATCH /api/admin/users/[id]/role` and `/members/[id]` Server Action allow an admin to demote themselves or the final admin, locking out administration. | `apps/web/src/app/api/admin/users/[id]/role/route.ts`; `apps/web/src/app/(main)/members/[id]/page.tsx:23-44` | Route all admin role updates through NestJS inside a serializable transaction with self-demotion/last-admin guards and mandatory audit logging. |
| SEC-13 | **Public `GET /api/db-check` Disconnects Shared Prisma Pool & Leaks Errors — Partially Resolved (Unit 3):** **Fixed in `apps/api`** (now runs `SELECT 1`, never calls `$disconnect()`, returns sanitized `"Database connectivity check failed"`). **Still open in legacy Hono `apps/web/server/app.ts:31-39`** (and public access policy remains for Phase 2). | `apps/api/src/modules/health/health.controller.ts:63-74` (fixed); `apps/web/server/app.ts:31-39` (open) | Restrict or retire legacy Hono `/api/db-check` during Phase 2 cutover. |
| SEC-14 | **Plaintext Credentials & Personal Emails in Open PRs & Tracked Seed Scripts — Partially Resolved (Unit 7):** Fixed in `packages/database/scripts/{seed-everything,seed-test-users,create-admin-user,seed-test-issues}.ts` (env-only credentials, zero password printing, no existing-account overwrite, `NODE_ENV=production` guard). **Still open:** Open PRs `#19`/`#20` (untouched per user decision), git history exposure, and legacy `http-auth-smoke.ts` (`TD-13`). | Open PRs `#19`, `#20`; `packages/database/scripts/http-auth-smoke.ts` | Leave PRs `#19`/`#20` untouched pending user approval; rotate any reused real credentials; refactor `http-auth-smoke.ts` in Phase 12. |
| SEC-15 | **Insecure Mobile Transport Flags in Production Config:** `NSAllowsArbitraryLoads: true` (iOS) and `usesCleartextTraffic: true` (Android) disable TLS enforcement globally. | `apps/mobile/app.json:18, 24` | Restrict cleartext/ATS exemptions strictly to local dev build profiles (config plugin / `eas.json` variants); require HTTPS in production. |
| SEC-16 | **Missing `__Secure-` Cookie Handling & Broken Cookie Parsing:** Middleware and session readers ignore `__Secure-better-auth.session_token` (used over HTTPS by Better Auth in production) and split cookies with `.split('=')[1]` (truncating base64 `=` padding). | `apps/web/src/middleware.ts:20-26`; `apps/web/src/lib/auth/session.ts:55`; `apps/api/src/common/auth/session.service.ts:81-87`; `apps/api/src/modules/auth/auth.handler.ts:150-153, 201-206` | Use a proper cookie parser (or Better Auth's built-in handler) that supports both standard and `__Secure-` cookie names. |
| SEC-17 | **Middleware Cookie-Presence-Only Check & Mobile Bearer Block:** `apps/web/src/middleware.ts` trusts cookie *presence* without validation, while simultaneously rejecting valid Bearer-only requests to `/api/issues-mobile`, `/api/users`, `/api/audit-log` with `401`. | `apps/web/src/middleware.ts:20-41` | Once `/api/*` routes live on `apps/api`, scope Next.js middleware to web page routes and validate real sessions on the server/API boundary. |

---

## MEDIUM Findings

1. **SEC-18 — Rate-Limit IP Spoofing & Unbounded Memory Growth:** `apps/api/src/common/guards/rate-limit.guard.ts:34-44` and `apps/web/server/middleware/rateLimit.ts:12` trust the first client-controlled `x-forwarded-for` hop. `rate-limit.store.ts:11` never evicts buckets (memory DoS). Callers drop `Retry-After` headers. Multiple auth/write endpoints lack rate limits.
2. **SEC-19 — TOCTOU Race Conditions:**
   - Last-admin demotion checks outside transactions (`admin.controller.ts:92-102, 160-175`, `bulk-role/route.ts:82-98`).
   - Issue PATCH ownership/status transition check outside `$transaction` (`issues.controller.ts:145-177`).
   - Comment access check outside `$transaction` (`comments.service.ts:49-82`).
   - Non-atomic notification mark-read (`notifications.controller.ts:97-102`).
3. **SEC-20 — Permissive CORS with Credentials in Production:** `apps/api/src/common/cors/cors.config.ts:8` and `apps/web/server/middleware/cors.ts:5` always allow `http://localhost:3000` with `credentials: true`. OPTIONS shim (`main.ts:40-47`) returns `204` even for disallowed origins.
4. **SEC-21 — User Enumeration & Timing Side Channels:** Sign-in skips password verification when email doesn't exist (`auth.handler.ts:48-76`); `/register` redirects to `?error=email-exists`.
5. **SEC-22 — Overbroad User Directory / PII Exposure:** `GET /api/users` (`users.service.ts:12-17`) and RSC pages (`tasks/page.tsx:169`, `tasks/new/page.tsx:178`) return **all** users' emails and roles with no pagination or workspace scoping.
6. **SEC-23 — Missing Audit Trail & Cascading History Loss:** Role changes (`PATCH /users/:id/role`, `bulk-role`, `/members/[id]`) and issue deletes write no audit logs; `IssueHistory` has `onDelete: Cascade` (`schema.prisma:253`), so deleting an issue deletes its audit trail (including `ADMIN_EXPORT` rows anchored to the oldest issue).
7. **SEC-24 — Public Blob ACL & DB `data:` URL Fallback:** Uploads use `access: 'public'` (`upload.service.ts:148`, `src/lib/upload.ts:144`) — no auth or revocation on sensitive attachments. Failing blob/disk writes silently base64-encode up to 10 MB files into PostgreSQL `url` columns (DB bloat/DoS).
8. **SEC-25 — `express-web-bridge.ts` Host Header Poisoning & Hop-by-Hop Forwarding:** Constructs URLs from untrusted `req.get('host')` (`lines 19-21`), buffers full responses via `arrayBuffer()`, and forwards hop-by-hop headers (`content-length`, `transfer-encoding`, `connection`).
9. **SEC-26 — Stale Notification Visibility:** `GET /api/notifications/:id` (`notifications.service.ts:33-72`) returns nested `issue.comments` and `issue.history` without re-checking current issue access after unassignment.
10. **SEC-27 — Mobile Cached Data Leak on Logout & Plaintext AsyncStorage Fallback:** `AppContext.tsx:208-231` never deletes `@cached_issues`, `@cached_members`, `@cached_notifications` on logout (shared-device leak). `secureStore.ts:36,51,62` falls back to plaintext `AsyncStorage` for auth tokens.
11. **SEC-28 — Unvalidated `email` Normalization:** `sign-in/email` (Next, Hono, Nest) trims without `.toLowerCase()`, inconsistent with `login-mobile`.
12. **SEC-29 — Unauthenticated Error / Metadata Leakage:** `auth.handler.ts:294` returns raw `err.message`; `prisma-exception.filter.ts:24-35` leaks DB constraint targets on `P2002`.
13. **SEC-30 — Missing Security Headers (`helmet` / CSP):** Neither `apps/api` nor `apps/web/next.config.ts` sets `X-Content-Type-Options`, `Referrer-Policy`, `Strict-Transport-Security`, `frame-ancestors`, or CSP.
14. **SEC-31 — Open Redirect Audit & Next-Redirect Swallow:** `post-login-redirect.ts` is safe (hardcoded `/dashboard`), so no open redirect today — but when wiring `?next=` support later, strict same-origin relative path validation will be required.

---

## LOW Findings

1. **SEC-32 — Dead `console.log` of Full Request URLs (Query PII) — RESOLVED (Phase 1 Unit 4):** `logging.interceptor.ts` and `server/middleware/logging.ts` now log pathname only (query strings stripped).
2. **SEC-33 — `admin-export` Unbounded Backpressure & Missing `select`:** Ignores `res.write()` backpressure and client disconnects (`admin-export.service.ts:114`).
3. **SEC-34 — Tracked Upload File in Git:** `apps/api/public/uploads/ca8542bd-b415-4e36-9bd0-b212acb31092.png` is committed despite `.gitignore`.
4. **SEC-35 — Missing `res.headersSent` Guard in Exception Filters:** `all-exceptions.filter.ts`, `prisma-exception.filter.ts`.
5. **SEC-36 — `GET /api/admin/export` Rate Limit Before Auth (Next.js):** IP-based before verifying admin role.
6. **SEC-37 — In-line Theme Script (`dangerouslySetInnerHTML`):** `apps/web/src/app/layout.tsx:66` is static and safe today, but will need a CSP nonce/hash once CSP is enabled.

---

## OWASP Top 10 Mapping (Key Gaps)

- **A01 Broken Access Control:** SEC-04 (IDOR), SEC-11 (static CASL), SEC-12 (last-admin), SEC-22 (user directory), SEC-26 (notification nested issue).
- **A02 Cryptographic Failures:** SEC-05 (hardcoded JWT fallback), SEC-15 (cleartext mobile traffic), SEC-27 (AsyncStorage token fallback).
- **A03 Injection / XSS:** SEC-01 (upload traversal + `.html`/`.svg` XSS), SEC-02 (`javascript:` URL XSS).
- **A04 Insecure Design:** SEC-05 (non-revocable JWTs), SEC-19 (TOCTOU races), SEC-23 (cascading audit deletion).
- **A05 Security Misconfiguration:** SEC-16 (cookie prefix), SEC-20 (CORS localhost), SEC-30 (missing headers/CSP).
- **A07 Identification & Auth Failures:** SEC-09 (no auth rate limiting), SEC-10 (unchecked sign-up body), SEC-21 (user enumeration).
- **A09 Logging & Monitoring Failures:** SEC-03 (plaintext session cookies logged), SEC-23 (missing audit logs), SEC-32 (URL query logging).
