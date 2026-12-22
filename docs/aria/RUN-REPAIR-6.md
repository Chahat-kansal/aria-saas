# RUN-REPAIR-6 — eight bugs found by today's sprints

## SUMMARY (23 Dec 2026)

**7 of 8 fixed, 1 parked (P3, admin impersonate).** Not pushed. No DDL, no production data changed, no message sent.

| phase | commit | state |
|---|---|---|
| P1 live viewer count | `94ee488` | fixed |
| P2 Xero + supplier disconnect | `4d35a4c` | fixed |
| P3 admin impersonate email | `88727eb` (log only) | **PARKED - authorisation** |
| P4 edit a house rule | `57404f5` | fixed |
| P5 flash agent baseline | `cbc9b97` | fixed |
| P6 context brain week start | `941644a` | fixed |
| P7 roster SMS/email times | `a62d10e` | fixed |
| P8 snapshot row-cap guard | `0b18a6a` | fixed |

**Gates on the tree merged with main `967f9b5` (merge `f24aa4f`), real exit codes:** tsc 0 (first attempt was killed
for memory, 137; the re-run alone finished 0) · vitest 0 (630 files, 5,644 tests) · eslint on changed files 0 ·
canon rail 0 · eval:ask 0. Every fix's mutation was replayed on this tree and went red. For P5 the replay turned a
failed read back into $0, a narrower mutation than the one in its entry below.
**NOT run:** `npm run build`, `npm run test:smoke` (RULE 13 applies to P1), `check:live`. Nothing was seen in a browser.

**Three things to know**
1. Impersonate still fails (400) for every business. `businesses.email` matches the owner's login for 1 of 6, so
   the asked-for one-word fix could sign an admin in to the wrong account. The right fix is server-side, in P3.
2. Nothing in the repo POSTs the live viewer count, so the stored count is not kept up to date by the app. P1
   closed the hole; it did not add the missing sync.
3. `cron/flash-outcomes` still reads its AFTER window unpaged (P5 sweep), so it can undercount above 1,000 sales.

Branch `repair-6` (worktree `/home/claude/wt/repair6`), from `main` @ `456226f`. Never pushed. No DDL.

---

## PHASE 1 — live-stream viewer count could be set by anyone

- **Premise verified.** `POST /api/community/live/viewers` had no session, no ownership check, took any
  number, and overwrote `peak_viewers` (so peak could fall). `community_live_streams` live: `viewer_count`,
  `peak_viewers` integer; status CHECK `active|ended`.
- **Consumers.** No in-repo caller POSTs this route (the broadcaster page only GETs it; viewers count presence
  client-side). So no existing caller is affected by the new refusals.
- **Change** (`src/app/api/community/live/viewers/route.ts`): signed-in user required (401); the stream must be
  active (404) and the user must pass `userCanUseBusiness` for the stream's business (403); `count` must be a
  whole number 0..100,000 (400); per-stream rate limit `live-viewers:<id>` 30/min via `lib/rate-limit.limit`
  (429); `peak_viewers = max(stored, count)`; stream read + update errors read (500). Success body unchanged
  `{ ok: true }`. GET unchanged.
- **Test** `viewers-guard.test.ts` — 9 cases (anon, non-owner, bad counts, rate limit, legit update, peak
  monotonic, write error, ended stream, GET unchanged).
- **Mutation.** Removed the 401 + 403 gates → 2 tests red (anon, non-owner). Restored.
- **Sweep.** Other writers of `viewer_count`/`peak_viewers`: **0** (only a select in `community/live/route.ts`).
- **Decision (standing table: two plausible implementations).** "Viewer session" vs "increment-only":
  viewers here are anonymous presence, so there is no viewer session to require; the only party that can
  legitimately know the tally is the broadcaster. Chose owner/POS-user session + bounds + rate limit + monotonic
  peak. Increment-only `viewer_count` was rejected: a live count must be able to fall when viewers leave.
- **RULE 13.** This touches route auth; `npm run test:smoke` needs `next build && next start`, which this
  sandbox cannot run (brief: do not run build). **Smoke suite NOT run** — run it before this ships.

## PHASE 2 — disconnect writers used a status the CHECK rejects

- **Premise verified (live CHECK dump, 21 Dec 2026).** `pos_oauth_integrations_status_check` =
  `pending|authorising|connected|revoked|error|token_expired`. `'disconnected'` is not in it.
- **Real-DB proof (rolled-back DO block on Sip Café):** `update … status='disconnected'` → **sqlstate 23514**;
  `status='revoked'` → OK. Transaction raised and rolled back; no row persists.
- **Change.** `src/app/api/xero/disconnect/route.ts` and `src/app/api/pos/suppliers/integrations/route.ts`
  write `'revoked'` (the value PARITY-11 used in `connector-tokens.ts clearConnectorTokens`) and read the error
  (Xero: both the `businesses` token clear and the integration update) → 500 with the message on failure.
- **Consumers.** `pos/setup/integrations/page.tsx` and `pos/setup/suppliers/page.tsx` ignore the response body
  and status, so the new 500-on-failure path cannot break a cached bundle. (They still optimistically drop the
  row on failure — listed below, not changed: UI wording/behaviour is out of scope.)
- **Test** `src/app/api/xero/disconnect/disconnect-status.test.ts` — the fake enforces the live CHECK (23514 on
  a disallowed status); 4 cases.
- **Mutation.** Put `'disconnected'` back in each route in turn → 2 red each time. Restored.
- **Sweep.** `'disconnected'` written to `pos_oauth_integrations`: **2** (both fixed); 0 others in src.

## PHASE 3 — admin impersonate reads `businesses.owner_email` — **PARKED (authorisation)**

- **Premise verified.** `businesses` has no `owner_email` (information_schema: `email`, `weekly_report_email`).
  `admin/businesses/page.tsx:82` therefore always sends `user_email: ''` and `/api/admin/impersonate` answers 400
  on every request. Impersonation is broken today — it fails closed.
- **Why parked, not fixed.** Live read: 6 businesses, **2** have `email`, and only **1** of those equals the
  owner's `auth.users.email`. The impersonate route generates a magic link for whatever `user_email` the client
  sends. Switching the page to `biz.email` would make impersonation "work" — and for the mismatching business it
  would mint a sign-in link for a DIFFERENT account (or fail), while the audit log records the intended
  `user_id`. That is an authorisation change, which the standing table parks.
- **The correct fix (needs a human):** `/api/admin/impersonate` should resolve the email server-side with
  `db.auth.admin.getUserById(user_id)` and ignore any client-supplied email; the page then needs no email at
  all. Code edit was made, then reverted — **nothing committed for this phase** except this log entry.

## PHASE 4 — editing a house rule wrote a rejected `source_type`

- **Premise verified (live CHECK dump).** `aria_business_memory_source_type_check` =
  `conversation|action_outcome|signal|manual|owner_stated|onboarding`; `editHouseRule` passed `'owner_edited'`.
- **Real-DB proof (rolled-back DO block):** insert with `owner_edited` → **23514**; `owner_stated` → OK.
  So every edit failed at step 1 (insert of the new version) and the owner's new wording never saved; the old
  rule stayed in force (no data loss, but the edit was a silent no-op returning `{ ok:false }`).
- **Change.** `src/lib/aria/house-rules.ts`: the new version is written with `owner_stated` (it IS the
  owner's statement; the replacement is already recorded by `superseded_by`).
- **Test.** `house-rules.test.ts`'s fake now enforces the live CHECK on insert; +2 tests (edit succeeds and is
  `owner_stated`; no source-type literal in the module is outside the CHECK).
- **Mutation.** Back to `'owner_edited'` → **4 red** — including the two PRE-EXISTING edit tests, which had
  passed all along against the bug because their fake did not model the CHECK (failure pattern #1).
- **Sweep.** `createHouseRule` callers: 3 (`onboarding`, `owner_stated`, the edit) — all allowed now. Other
  `source_type` writers to `aria_business_memory` (memory route `manual`, pattern/causal `signal`, memory-writer
  and extract `conversation`): all allowed. **0** further violations.

## PHASE 5 — flash agent called a non-existent `sum_revenue` rpc

- **Premise verified.** `pg_proc` has no `sum_revenue`. Every run errored into an UNPAGED fallback
  `pos_sales` read whose error was discarded: >1,000 sales in 2 h → undercount; failed read → **$0 baseline**.
- **Change** (`src/lib/agents/flash-revenue-agent.ts`): new exported `readTwoHourRevenueBaseline(businessId, now)`
  over the canonical `getRevenueForWindow` (revenue-snapshot.ts — same `sumCompletedSales` as
  `getRevenueForRange`: completed-only, keyset-paged, throws rather than return a partial). A failed read →
  `revenue_in_2h_before = null` (column is nullable numeric, live) plus the error pushed to the run's `errors`;
  projections use `?? 0` there exactly as the old $0 did, but the STORED baseline is now unknown, not $0.
- **Decision (code wins over the brief).** The brief said `getRevenueForRange`; that helper takes calendar
  dates, the wrong window for "the last 2 hours". `getRevenueForWindow` is its instant-window form on the same
  rail — not a 4th copy.
- **Consumers of `revenue_in_2h_before`.** `cron/flash-outcomes` does `Number(x) || 0` and claims no lift when
  the baseline is 0/null — honest. `dashboard/agents/page.tsx` only types it (never renders). `api/agents/flash-revenue` selects it. No consumer breaks on null.
- **Test helper.** `snapshot-fake-db.ts` gained `.gt()` (additive, test/eval only) so the fake can page.
- **Test** `src/lib/agents/flash-revenue-baseline.test.ts` — 1,500 sales in window → exactly $3,000 (draft and
  out-of-window excluded); failed read → null + error; empty window → real $0; no `sum_revenue` rpc.
- **Mutation.** Restored the rpc + unpaged fallback → **3 red** (2,000 instead of 3,000; $0 instead of null; rpc
  present). Restored.
- **Sweep.** `rpc('sum_revenue')`: 1 (fixed). Not fixed, listed: `cron/flash-outcomes` computes the AFTER
  window with its own unpaged `pos_sales` read (same 1,000-row cap) — should use `getRevenueForWindow` too.

## PHASE 6 — context brain printed the venue's Monday as Sunday on Vercel

- **Premise verified.** `answer-council.ts` passes the true UTC instant of the venue's Monday 00:00;
  `weekStart.toDateString()` renders it in the server zone → "Sun Dec 20 2026" on a UTC server for Melbourne.
- **Change** (`src/lib/aria/context-brain.ts`): `formatWeekStartForVenue(weekStart, tz)` (Intl, venue zone, same
  "Mon Dec 21 2026" shape); zone from the cached `resolveBusinessTimezone` (already warmed by the council).
  Only the date in the prompt changes — wording identical. Prompt length unchanged → cost delta +$0.0000.
- **Test** `src/lib/aria/context-brain-weekstart.test.ts` (process TZ pinned to UTC): Melbourne and Perth
  Mondays format as Monday; the actual prompt sent to Gemini (fetch stubbed) says "Week starting: Mon Dec 21 2026".
- **Mutation.** Back to `toDateString()` → 1 red. Restored.
- **Sweep.** `toDateString()` in server code, listed not fixed: `api/crons/aria-intelligence/route.ts:150`
  (UTC-day dedupe), `lib/owner-app/jobs.ts:74` (UTC "already ran today"), `api/warehouse/...` (warehouse parked).
  The rest are client components (browser zone — correct).

## PHASE 7 — roster-published SMS/email printed UTC shift times

- **Premise verified.** `staff/roster/publish/route.ts` printed `start_time.slice(11,16)` (UTC hours of a zoned
  instant) and a day from `toLocaleDateString` in the server zone. Melbourne Mon 07:00–15:00 → "Sun 20:00-04:00".
- **Change.** New `src/lib/staff/roster-notify.ts` (`shiftNoticeParts`, `shiftSmsText`) over the award engine's
  `localWallClock` — the same conversion FIX-ROSTER-TZ's `summariseRoster` uses. The route resolves the venue zone
  once and passes it to the SMS and email lines. **Wording unchanged** (same en-AU day labels, same separators);
  only the values are now the venue's. A naive local string comes out exactly as before.
- **Test** `src/lib/staff/roster-notify.test.ts`: formatter (Melbourne, Perth, naive) + the route itself with SMS
  and Resend stubbed — SMS carries "Mon, 21 Dec 07:00-15:00", email "Monday 21 Dec: 07:00–15:00".
- **Mutation.** Restored the route's old slicing → 1 red (the route test). Restored.
- **Sweep.** `start_time.slice(11, 16)` elsewhere: `components/staff/ShiftCard.tsx`, `staff/portal/page.tsx`,
  `staff/portal/schedule/page.tsx` (client display of possibly-zoned strings — listed, not fixed: UI/staff-app
  domain, staff portal may be a cached client), `dashboard/staff/roster/page.tsx:220` (builds naive strings — fine).

## PHASE 8 — snapshot said "unknown" for any takings window with ≥1,000 sales

- **Premise verified.** `business-snapshot.ts` threw (→ unknown) when `transaction_count >= ROW_CAP`. Since
  FIX-ROSTER-TZ P2 the revenue helpers page by keyset and throw on a failed page / runaway loop, so a returned sum
  is exact. Live: Sip Café has **1,802** completed sales — its 28-day/all-time windows were being hidden.
- **Change.** Guard removed for takings only; a helper throw still lands in `fact()` → unknown. The stock and
  timesheet cap guards stay (those are single requests).
- **Test.** The old test asserting "fills the row cap → unknown" was **rewritten, not deleted** (reason in the
  file): 1,500 sales today → shown, count 1,500, $3,000; plus a new case: failed `pos_sales` read → still unknown.
- **Mutation.** Re-added the guard → 1 red. Restored.
- **Sweep.** Other `transaction_count >=` / row-cap guards on paged revenue sums: **0**.
- **Residual, recorded.** Paging is exact only while PostgREST max-rows ≥ `REVENUE_PAGE_SIZE` (1,000 — the
  Supabase default). That setting is not readable from SQL (`pgrst.db_max_rows` unset in the DB; it lives in the
  dashboard) — **unverified**. If it were ever lowered below 1,000, `sumCompletedSales` would stop after a short
  first page. Hardening = page until an EMPTY page (one extra request per sum); not done — revenue-snapshot.ts
  was not in this sprint's scope.
