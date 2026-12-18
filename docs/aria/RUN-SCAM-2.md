# RUN-SCAM-2 — owner account watch: sign-in alert, readable activity log, export alarm

**SUMMARY** — 3 phases done, 0 parked (1 optional DDL parked inside Phase 1). 3 commits, local only.
1. Owners now get ONE urgent "Was this you?" card + push when their account appears on a new device or region; confirming needs their password. Nothing is ever locked.
2. Customer/staff exports are logged; big ones or after-hours ones raise a card. The Customers CSV is reported by the browser (bypassable — say so).
3. The activity log page existed but was unreachable; it is now linked from Account security with a plain-English "who did what" feed. Nothing was tested live in a browser.

Founder instruction (19 Dec 2026): "build them all" — protect owners' accounts and data.
Slice: SCAM-3, SCAM-4, SCAM-5. **Watch-and-warn only**: no DDL, no auth-flow change, no lockout,
no message to staff or customers. Commit per phase, local only (coordinator pushes).

## PREFLIGHT (live, Supabase MCP, 19 Dec 2026)

| object | finding |
|---|---|
| `audit_logs` | business_id, user_id (FK auth.users), action text (**no CHECK**), resource_type, resource_id **uuid**, ip_address, user_agent, metadata jsonb, created_at. RLS: owner-only (`business_id IN businesses WHERE user_id = auth.uid()`). 15 rows, all `business.switched`. |
| `activity_log` | business_id, action_type, description, metadata. 129 rows (sale_completed, leak, register_*, owner_decision_*). Read by `/api/pos/audit-log`. |
| `admin_audit_log` | platform-admin table (admin_email…), no business_id — not an owner surface. |
| `owner_notifications` | reason CHECK = decision_waiting/job_needs_input/job_failed/job_done; subject_type CHECK = decision/job. A new reason would need DDL → **not used directly**; alerts go through `createDecision` → `decision_waiting` push (the existing owner path). |
| `auth.sessions` | has ip + user_agent, but auth schema is not reachable via PostgREST and no public function reads it (pg_proc searched). |
| `business_hours` | day_of_week, open_time, close_time, is_closed — 21 rows live. |
| `aria_autopilot_actions` | domain CHECK includes `compliance`; priority CHECK urgent/important/routine. |
| helpers | `logAuditEvent` (src/lib/audit.ts) — existing audit writer, **discarded its insert error** (RULE 7). `requireOwner`/`resolveMembership` (src/lib/access/membership.ts). `withBusinessContext` resolves owner-owned businesses only. `/profile` = account security (password change → signs out other sessions; Sign out everywhere). |

## PHASE 1 — SCAM-3 new-device / new-region sign-in alert

- **files**: `src/lib/security/sign-in-watch.ts` (new), `src/lib/security/sign-in-watch.test.ts` (new),
  `src/app/api/security/session-seen/route.ts` (new), `src/components/dashboard/SignInWatchBeacon.tsx` (new),
  `src/app/dashboard/layout.tsx` (+3, mount), `src/lib/audit.ts` (new action names; insert error now logged + returned, never thrown).
- **how**: dashboard beacon (once per browser session) → owner-only route → device (browser/OS/kind, no versions)
  + region (Vercel `x-vercel-ip-country` / `-country-region`; city display-only) compared against this
  account's `auth.session_seen` rows in `audit_logs` over 90 days. First sighting = baseline (no alert).
  New device or region → ONE `createDecision` card, kind `security_new_sign_in`, domain compliance,
  priority urgent, `requires_stepup: true` (confirming "it was me" needs the password; a manager can never
  clear it), `emit: false` (not a proposal — keeps the moat delta clean), `notify: true` (existing owner push).
  Card: device, place, masked IP, time, link to Account security (`/profile`), "Nothing has been locked or changed."
- **guards**: history unreadable → no record and no alert (never makes an attacker device "known");
  sighting row failed → no alert (would re-alert every load); one row per device+region per 24 h.
- **sibling sweep**: `logAuditEvent(` callers = 4 (businesses/switch, visa delete-all-data, visa file-key,
  visa export-data) — all `await` and ignore the return; unchanged behaviour. Other `audit_logs` writer:
  `pos/parcel-tracking` (direct insert, out of domain, untouched).
- **mutation**: baseline→'new_device' + unknown-location→'new' → **3 red** (18 tests); restored → 18/18.
- **gates**: scoped tsc 0 · vitest 18/18 · eslint 0 · canon rail: 0 new in my files (1 pre-existing hit in
  another worker's `src/lib/pos/till-fraud-watch.ts:130`, not mine, not touched) · full `npm run build` not run (memory; scoped tsc per instruction) · hook n/a (no push).
- **NOT done**: reading `auth.sessions` directly (DDL — PARKED below); POS layout not beaconed (owner
  sign-ins via the dashboard only); a race of two simultaneous first loads can raise two cards (rare; createDecision is not deduped by design).
- **needs a human**: the card + push were not exercised against production (would create a real decision
  row for Sip). Proven at unit level only.

## PHASE 2 — SCAM-5 export alarm  (done before the log UI so the log has export rows to show)

- **files**: `src/lib/security/export-watch.ts` (new), `src/lib/security/export-watch.test.ts` (new),
  `src/app/api/security/export-seen/route.ts` (new), hooks in `src/app/api/business/export/route.ts`,
  `src/app/api/account/export/route.ts` (one entry per business), `src/app/api/pos/timesheets/export/route.ts`,
  `src/app/api/staff/payroll/[id]/export/route.ts`, `src/app/dashboard/customers/page.tsx` (+2, fire-and-forget beacon).
- **how**: every customer/staff export → `audit_logs` `data.exported` (kind, row count, source, actor, flags).
  Flags: **large** (customers ≥ 200, staff ≥ 20 — documented defaults, no per-business baseline exists yet) and
  **outside trading hours** (`business_hours` in the business timezone, 60-min grace, overnight trading handled;
  no hours row → UNKNOWN, never claimed). Any flag → one urgent `security_data_export` decision
  (step-up to confirm, emit:false, existing owner push) + `security.export_alert` row. Exports are never blocked or delayed beyond the log write.
- **client-reported**: browser-built CSVs report via `/api/security/export-seen` (owner or active owner/manager member
  of that business via `resolveMembership`, else 403); stored with `client_reported: true` — covers the normal path, not a deliberate bypass.
- **sibling sweep**: server export routes = 9 (`find src/app/api -path "*export*"`); personal-data ones hooked = 4.
  Not hooked: `community/me/export` (a customer exporting their OWN data — not an owner-data leak), `visa/export-data`
  (already writes `data.exported` via logAuditEvent), `aria/ask/export`, `pos/bas-export`, `pos/shift-reports/payroll-export` (aggregate; left).
  Client-built CSVs with staff personal data NOT yet beaconed (listed for a follow-up): `dashboard/staff/page.tsx:431`
  (timesheets), `dashboard/staff/training/page.tsx:575`, `pos/timesheets/page.tsx:87`. Product/stock CSVs (7) are not personal data.
- **mutation**: unknown hours → "outside" → **2 red** (12 tests); restored → 12/12.
- **gates**: scoped tsc 0 (incl. `payroll/[id]` verified via --listFilesOnly) · vitest 12/12 · eslint 0 errors
  (1 pre-existing warning customers/page.tsx:139) · canon rail pass · full build not run.
- **discovered**: `pos/timesheets/export` resolves its business with a local `getBid` that returns
  `user_active_business.business_id` **without re-checking ownership** (unlike the canonical
  `resolveOwnerBusinessId`). Whether that is exploitable depends on who can write `user_active_business` — not
  checked, out of domain, flagged for the security sprint. Also: `staff/payroll/[id]/export` ignores `linesQ.error`.
- **NOT verified live**: no real export was run against production (would write real audit rows/cards for Sip).

## PHASE 3 — SCAM-4 readable activity log

- **files**: `src/lib/security/activity-feed.ts` (new), `src/lib/security/activity-feed.test.ts` (new),
  `src/app/api/security/activity/route.ts` (new, owner-only, read-only), `src/app/dashboard/settings/audit-log/page.tsx`
  (+ "Who did what" feed with filters Everything / Sign-ins / Exports / Alerts / Changes / Views / Day-to-day; raw table, filters and CSV kept as-is; labels for the 3 new actions),
  `src/app/profile/page.tsx` (+ "Activity log → View" row in Security), card copy in sign-in-watch/export-watch aligned to the real button name "Sign out all devices".
- **how**: one formatter over the two EXISTING stores — `audit_logs` (account events) + `activity_log` (operations) —
  merged newest-first. Who: owner → "You", linked team member → pos_users display_name/name + role, anything else →
  "Someone (account not on your team list)" (never a guessed name). Where: device · city/region/country · masked IP, or nothing.
  Flagged rows (new-device/region sign-ins, flagged exports, alerts, deletions) get a red "Check this".
- **discovered (pattern #1)**: `/dashboard/settings/audit-log` had **no link anywhere** in the app — it existed and nobody could reach it. Now linked from Account security.
  Its page header still says "Required by MARA Code of Conduct" (visa-agent era copy) — left, wording is not mine to change.
- **sibling sweep**: audit/activity stores = 3 (`audit_logs`, `activity_log`, `admin_audit_log`); the first two are merged,
  `admin_audit_log` is platform-admin (no business_id) and excluded. Other activity viewers left untouched: `/pos/audit-log` (activity_log), `/api/aria/activity-narrative`.
- **mutation**: unknown actor → "You" + unmasked IP → **3 red** (6 tests); restored → 6/6. `src/lib/security/` suite 69/69.
- **gates**: scoped tsc 0 · vitest green · eslint 0 · canon rail pass · full build not run.
- **NOT verified**: rendered page not opened in a browser (no session here); the API response was not hit live.
  Founder check: open Account security → Activity log → View and confirm the feed renders.

## PARKED — DDL (RULE 10a), exact SQL for founder approval

P-1 (optional, stronger SCAM-3 source — server-side session list, catches sign-ins that never open the dashboard):
```sql
create or replace function public.owner_recent_sessions(p_user_id uuid, p_since timestamptz)
returns table (session_id uuid, created_at timestamptz, ip text, user_agent text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.created_at, host(s.ip), s.user_agent
  from auth.sessions s where s.user_id = p_user_id and s.created_at >= p_since
  order by s.created_at desc limit 200
$$;
revoke execute on function public.owner_recent_sessions(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.owner_recent_sessions(uuid, timestamptz) to service_role;
```

## NEEDS SUPABASE DASHBOARD SETTINGS (not code) — menu paths UNVERIFIED, check in the dashboard

- **MFA (TOTP)** for owner accounts: Auth → Multi-Factor. No MFA enrol UI exists in `/profile` today — a later sprint.
- **Leaked-password protection** (HaveIBeenPwned check): Auth → Password security.
- **Session timebox / inactivity timeout**: Auth → Sessions (Pro plan feature).
