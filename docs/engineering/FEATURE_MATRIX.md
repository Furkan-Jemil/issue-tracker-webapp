# Feature Matrix — Furkan Issue Tracker

**Audit Date:** 2026-12-25  
**Legend:** `✅ Real & Working` | `⚠️ Partial / Buggy` | `🚧 Stub / Redirect` | `❌ Missing`

---

## 1. Authentication & Accounts

| Feature | Web (`apps/web`) | NestJS (`apps/api`) | Mobile (`apps/mobile`) | Notes / Gaps |
|---|---|---|---|---|
| Email/password sign-in | ⚠️ | ⚠️ | ⚠️ | Missing rate limit everywhere; email case drift; Web `/login` emits HS256 JWT incompatible with Nest/Hono/Next `get-session`. |
| Registration | ⚠️ | ⚠️ | ⚠️ | Web `/register` swallows `NEXT_REDIRECT`; raw body forwarded unchecked (role injection risk); mobile auto-login silently fails. |
| Session lookup / validation | ⚠️ | ⚠️ | ⚠️ | Cookie prefix (`__Secure-`) missing; JWT bypass skips DB revocation; mobile offline startup error logs user out. |
| Sign-out & revocation | ⚠️ | ⚠️ | ⚠️ | Web `/logout` fails to revoke JWT's DB session row; mobile doesn't clear cached data on logout. |
| Email verification / Password reset | ❌ | ❌ | ❌ | `Verification` table exists in schema, no flows implemented. |
| OAuth / SSO | ❌ | ❌ | ❌ | `@better-auth/sso` installed in `apps/web` only, unused. |
| Biometric unlock (Mobile) | N/A | N/A | ❌ | `expo-local-authentication` installed, 0 usages. |

---

## 2. Issue Lifecycle & Collaboration

| Feature | Web | NestJS | Mobile | Notes / Gaps |
|---|---|---|---|---|
| Create issue | ⚠️ | ⚠️ | ⚠️ | Web `/tasks/new` skips `$transaction`, assignee notification, title cap, URL scheme validation. API `screenshotsMeta`/URL unvalidated. Mobile omits client 10MB check & has duplicate-name assignee bug. |
| List issues (with server pagination) | ⚠️ | ⚠️ | ⚠️ | Web pagination drops active filters; Nest/Next mobile list endpoints are **unbounded**; mobile paginates/searches client-side only. |
| View issue detail | ⚠️ | ⚠️ | ⚠️ | Web `/tasks/[task-id]` blocks assignees (`assigneeId`) from viewing. Mobile edit drops `url`/files. |
| Edit issue | ⚠️ | ⚠️ | ⚠️ | Nest `ALLOWED_UPDATE_FIELDS` drops `url`; TOCTOU status transition race; Web `actions.ts` duplicates `STATUS_TRANSITIONS`. |
| Archive / soft delete | ❌ | ❌ | ❌ | Only hard delete exists. |
| Hard delete issue | ⚠️ | ⚠️ | ⚠️ | Blocked for non-ADMIN by CASL; cascades away `IssueHistory`; no audit record written. |
| Status workflow transitions | ⚠️ | ⚠️ | ⚠️ | Enforced via 3 copies (shared, web actions, mobile screen). Not customizable. |
| Priority / Severity / Type | ⚠️ | ⚠️ | ⚠️ | Mobile omits `CRITICAL` priority & `BLOCKER` severity options. |
| Comments | ⚠️ | ✅ | ⚠️ | Next `POST /api/comments` blocks assignees (Hono/Nest allow); no edit/delete/threading/pagination. |
| Screenshots & attachments | ⚠️ | ⚠️ | ⚠️ | **SEC-01/07:** traversal, arbitrary extensions, missing magic bytes on base64/attachments; mobile removal is local-only on edit. |
| Search & multi-filter | ⚠️ | ❌ | ⚠️ | Web `GET /api/issues/search` exists; **missing** in NestJS; `command-palette.tsx` unused; no saved filters. |
| Bulk actions | ✅ | ❌ | ❌ | Web only (`tasks-bulk-actions.ts`). |
| Labels / Categories / Due dates / Milestones | ❌ | ❌ | ❌ | Not in schema. |
| Watchers / @Mentions / Issue links / Dependencies / Duplicates | ❌ | ❌ | ❌ | Not in schema or UI. |
| Human-readable issue key (e.g., `FJ-123`) | ❌ | ❌ | ❌ | UUID only. |

---

## 3. Workspaces, Projects, Teams & Admin

| Feature | Web | NestJS | Mobile | Notes / Gaps |
|---|---|---|---|---|
| Workspaces / Organizations | ❌ | ❌ | ❌ | Single flat tenant today. |
| Projects & Project Membership | ❌ | ❌ | ❌ | Not in schema. |
| Teams & Member Invitations | ❌ | ❌ | ❌ | Not in schema. |
| Member directory | ⚠️ | ⚠️ | ⚠️ | Unbounded, exposes emails to all roles; Web `/members` layout redirects non-admins to `/issues` (404). |
| Role management (single & bulk) | ⚠️ | ⚠️ | ⚠️ | Web single-role lacks last-admin/self-demotion guard; Next lacks `PATCH /admin/users/[id]/role`; TOCTOU races; no audit logs. |
| DB-driven CASL permissions | ✅ | ❌ | ❌ | Web uses `defineAbilitiesForAsync`; NestJS uses static fallback; `USER` == `TESTER` in fallback. |
| Audit log viewing | ⚠️ | ⚠️ | ⚠️ | Web count ignores `where` filter, omits `UPDATED` filter; Nest/Hono accept unvalidated `event`; Mobile `BottomTabBar` shows AuditLog **only to non-admins**! |
| Admin data export (JSON) | ⚠️ | ⚠️ | ❌ | Works on Web/Nest (no `attachment` export on Web; backpressure/anchor bugs); mobile calls nonexistent `/api/audit-log/export`. |
| Admin settings page | 🚧 | ❌ | 🚧 | Web redirects to `/admin/audit-log`; Mobile `AdminSettingsScreen` unreachable & uses wrong cache keys. |
| Profile view & edit | ⚠️ | ⚠️ | ⚠️ | **Missing** `PATCH /api/users/profile` in NestJS; Mobile `onBlur` races Save tap. |

---

## 4. Dashboard, Notifications, Real-Time & AI

| Feature | Web | NestJS | Mobile | Notes / Gaps |
|---|---|---|---|---|
| Dashboard KPIs & charts (real DB) | ⚠️ | ⚠️ | ⚠️ | Web KPI vs chart scoping mismatch (`assigneeId`); `trendLabel` always says "this month"; Nest runs 12 `count()` queries. |
| Resolution time / workload / overdue analytics | ❌ | ❌ | ❌ | Not implemented. |
| Notifications list & unread count | ⚠️ | ✅ | ⚠️ | Web fetches `limit=150` (clamped 100), cancels debounced PATCH on unmount; Mobile mark-one/delete/clear are local-only. |
| Real-time updates | ⚠️ | ❌ | ❌ | Web SSE uses in-process `EventEmitter` (breaks multi-instance); **missing** in NestJS. |
| Push notifications (Mobile) | N/A | N/A | ❌ | `expo-notifications` installed, 0 usages. |
| i18n / Amharic localization | ❌ | N/A | 🚧 | `apps/mobile/src/i18n/index.ts` exists but is never imported. |
| Dark mode | ⚠️ | N/A | ✅ | Web has hardcoded light/dark-only colors on 4 screens; Mobile `app.json` forces `userInterfaceStyle: "light"`. |
| AI capabilities (any) | ❌ | ❌ | ❌ | Planned for Phase 9 — see `AI_ROADMAP.md`. |
