# RUN-SCAM-FIX-1 — till scam/fraud fixes (refund limits, coached-scam pause, honest bank figure, export/audit wiring)

Founder approval 19 Dec 2026: "Build every single thing end to end with precision and accuracy".
Commits are local only (coordinator pushes). Gates per phase: scoped `tsc` (temp tsconfig over the
phase's files + everything they import — memory is tight on this box, a full-repo tsc/`next build`
was not run per phase), `vitest` on the touched areas, `eslint` on touched files, canon rail
`--working-tree` (new files `git add -N`). **The pre-push hook did not run** (no push from this worker).

## Summary (updated as phases land)

**6 of 6 phases done, 0 parked, 0 DDL needed.** Three things the founder most needs to know:
1. **The till's audit log has never recorded anything** (0 rows): its RLS allows owners to READ but
   has no INSERT policy, and the writer threw the rejection away. Fixed (admin-client writer, error
   read) — refunds, returns, voids, discounts and overrides now leave a row naming the staff member,
   which is what SCAM-1's till fraud watch reads. Proven live with rolled-back probes.
2. **Reconciliation was silently dropping every day that had a cash session** (status values the
   CHECK rejects) **and inventing the bank figure.** Both fixed; the bank figure is now real or unknown.
3. **Refund limits and the scam pause are live in code but inert until set** — except the gift-card
   pause, which defaults to A$100. Owner sets all three on /pos/settings/enterprise.

**Not run:** full-repo `tsc`, `npm run build`, smoke suite, check:live, pre-push hook (no push from
this worker; memory-limited box). Each phase ran scoped tsc over its files and all their imports.

| phase | status | commit |
|---|---|---|
| P1 staff refund limits | done | 6bb0d34 |
| P2 coached-by-a-scammer pause | done | 657ac72 |
| P3 honest bank figure | done | 5a72cb7 |
| P4 export business resolution + error reads | done | 32ff72d |
| P5 browser-built staff CSVs → export alarm | done | 19a9936 |
| P6 pos_audit_log empty → refund/void staff attribution | done | (this commit) |

---

## P1 — Staff refund limits

**Preflight findings (code wins over the brief):**
- The per-refund setting ALREADY EXISTED: `businesses.enterprise_policies.max_refund_no_approval`,
  saved by `/pos/settings/enterprise` since LIVE-REPAIR-5 — and read by nothing (failure pattern #1).
  It is now enforced. Per-shift is a new key in the same jsonb (`max_refund_per_shift_no_approval`);
  no DDL needed. Live: 0 businesses have any enterprise_policies set, so no till changes behaviour
  until an owner sets a limit.
- `PosPermissions.max_refund_amount` (per-role) also exists and is also enforced nowhere. Left alone —
  the brief asks for an owner-set business limit; wiring per-role limits is a separate decision.
- Manager PIN mechanism reused, not copied: `ManagerPinModal` → `/api/pos/manager-verify` →
  `signManagerToken`; routes check with `verifyManagerToken`. (Two other override routes exist —
  `/api/pos/manager-override` and `/api/pos/users/verify-override` — they return no token, so they
  cannot authorise a later request; not used.)
- Refund routes found: `/api/pos/returns` (ReturnModal — the main till path, NO PIN before),
  `/api/pos/sales/return` (history page inline return, NO PIN before), `/api/pos/sales/[id]/refund`
  and `/api/pos/refund-unlinked` (already require a manager token on EVERY refund — stricter than any
  limit; no UI caller found for either). Gate added to the first two.

**Changes:** `src/lib/pos/refund-limits.ts` (new: policy read, pure evaluate, shift total, the one
gate), `api/pos/returns/route.ts`, `api/pos/sales/return/route.ts` (priced from the original sale's
lines server-side, checked before any quantity is claimed), `api/pos/enterprise-policies/route.ts`
(+1 allow-listed key), `pos/settings/enterprise/page.tsx` (+1 field), `ReturnModal.tsx` and
`pos/history/page.tsx` (403 `requires_override`/`flag:'refund_limit'` → ManagerPinModal with the
plain-language reason → resend with `manager_token`), `ManagerPinModal.tsx` (optional `message` prop).

**Decisions (standing table):** shift = open register session (capped at 24h back), else today
(AEST); business-wide total (a coached staff member cannot split across logins); unreadable policy or
shift total → fail closed (ask for PIN); exchanges are not limited (no money out). Response shape:
new 403 only when an owner-set limit is exceeded; every consumer is in-repo and updated in this commit.

**Sweep:** refund/return POST routes = 4 (2 gated, 2 already PIN-on-every-refund). `onClick={submit}`
handlers changed to `() => submit()` (2) so the click event is never sent as a manager token.

**Mutation checks:** per-refund comparison disabled → 3 red; unknown shift total treated as 0 → 1 red;
gate ignores policy → 3 red; gate call removed from `/api/pos/returns` → 1 red. All restored → green.

**Canon rail:** flagged `ad-hoc-revenue-sum` on the refund-total sum (total_amount + .reduce in one
file). False positive — it is a refund total (`status='refunded'`), not revenue. Rewritten as a loop
with the reason in a comment; recorded here rather than bypassed.

**Gates:** scoped tsc 0 · vitest pos (54 files / 331 tests) green · eslint clean · canon pass.

**NOT done:** per-role `max_refund_amount`; refund-to-original-card enforcement (P2 covers the
warning); `/api/pos/sales/[id]/refund` + `refund-unlinked` untouched (already stricter).

---

## P2 — "Coached by a scammer" pause

**What it does:** before the till continues, staff must answer *"Is someone on the phone telling you
to do this? The owner never asks for this."* — two buttons: "Yes, someone asked — stop" / "No — the
customer is buying them". Shown when:
- **Terminal sale** — gift-card lines (store or third-party: Apple, Google Play, Steam, prepaid
  Visa… matched on product name OR category name) total more than the owner's amount.
- **Gift-card issue page** (`/pos/gift-cards`) — issuing a card above the owner's amount.
- **Refund** (ReturnModal) — refund method `card` instead of `original_payment`. The till stores no
  card numbers, so "a different card" is exactly "not the original payment".

**Sale path:** the check is pure and synchronous (`src/lib/pos/scam-pause.ts`) on the cart already in
the browser; the owner's amount is loaded ONCE at mount (`/api/pos/enterprise-policies`), never at
pay time. The answer is logged fire-and-forget (`fetch(..., {keepalive:true})`, not awaited) — no
network wait was added to completing a sale. The gate sits after the existing age gate in
`processSale()` and returns before `setProcessing(true)`; nothing after it changed.

**Audit path:** new `POST /api/pos/audit-log` (same route that already served the GET) writes
`pos_audit_log` action `scam_warning_acknowledged` / `scam_warning_cancelled`, reason_code = kind,
amount, staff (`pos_user_id` only if that pos user belongs to the business), performed_by. Written
via supabaseAdmin — pos_audit_log has a SELECT-only RLS policy (see P6) — and the insert error is read.

**Owner setting:** `gift_card_scam_warn_amount` in enterprise_policies (+ field on
/pos/settings/enterprise). **Decision:** unset → default A$100 (a warning, never a block); the brief
says "owner-set amount", the alternative (off until set) would protect no one on day one. Logged so
the founder can reverse it — one constant, `DEFAULT_GIFT_CARD_WARN_AMOUNT`.

**Regex trap avoided:** "vanilla" alone would flag every Vanilla Latte — only "vanilla visa/mastercard/
gift/prepaid" match. Tested against Vanilla Latte, Flat White, Giftwrap ribbon, Card table.

**Mutation checks:** threshold comparison removed → 1 red; acknowledged-amount comparison removed →
1 red; refund pause always false → 1 red; audit-log error check removed → 1 red. Restored → green.

**Gates:** scoped tsc 0 (incl. terminal page) · vitest pos (56 files / 358 tests) green · eslint 0
errors (1 pre-existing warning, terminal :1134) · canon: my files clean (2 violations reported are in
`src/app/login/mfa/page.tsx`, another worker's uncommitted file — not touched).

**Discovered (not fixed — sale path):** the existing age-verification modal calls `processSale()` in
the same tick as `setAgeVerified(true)`, so the stale closure re-opens the age modal once; staff must
tap twice. Pre-existing; sale path; left for a human-present fix.

---

## P3 — Fix the fabricated bank figure

**Live preflight (read-only, Supabase MCP, 19 Dec 2026):** `daily_reconciliations.bank_deposits_total`
is `numeric NULL default 0` → nullable, no DDL needed, nothing parked. 815 rows, ALL
`status='pending'`, `bank_data_source='not_available'`, 0 with a non-zero bank figure.
`daily_reconciliations_status_check` = `pending | reconciled | flagged | reviewed`.

**Fix:** the agent now writes REAL bank credits dated that day (`bank_transactions`, credit
direction) when an active Basiq connection's feed covers the day, else **NULL**. It used to write
`pos_card_total` ("approximation") when a connection existed and 0 when not.
The bank read is ONE helper, `src/lib/pos/bank-credits.ts` (`readBankCredits`), extracted from
SCAM-2's money check; `daily-money-check-run.ts` now calls it too (identical logic, so the two cannot
drift). A read error is logged and recorded as unknown (NULL), never 0.

**Variance:** stays the cash-drawer variance. Same-day bank credits vs same-day POS is not a valid
comparison (card settlement lands D+1..D+3); the honest bank-vs-till comparison is SCAM-2's money
check over the settlement window. Previously the variance was computed against the fabricated figure.

**Discovered and fixed in the same function (silent failure, RULE 7):** the agent wrote status
`'balanced'` / `'variance'`, which the CHECK rejects, and never read the upsert error — so **every day
that had a closed cash session failed to save** (explains why all 815 rows are 'pending'; it also
means SCAM-2's money check had no tender split for those days). Now writes `'reconciled'` /
`'flagged'` and logs the upsert error. With no cash session the day stays `'pending'` (a bank figure
alone reconciles nothing). Readers updated to accept both spellings: `dashboard/agents` (dots, badge,
"Days Reconciled"), `dashboard/finance` (reconColor), `api/agents/reconciliation/daily`
(unresolved_count), the agent's quarterly handover count.

**Readers show "unknown":** `dashboard/agents` reconciliation detail → "Bank total: unknown — no bank
feed for this day" when NULL. `finance/overview` does not select the column. The variance-explanation
LLM prompt now says "Bank credits that day: unknown (no bank feed covering this day)" instead of
"$0.00"/card total. RULE 11: same call, same model, same frequency, ~+12 input tokens; that call is not
itemised in `scripts/ai-cost-model.json` (pre-existing gap); model total unchanged at $1.20/biz/day.
`decision_data` gains `bank_total_known`.

**No backfill** (standing table): the 815 historical rows keep their 0s; they are all
`not_available`, so a reader can already tell they carry no bank data.

**Mutation checks** (`reconciliation-bank-figure.test.ts`, drives the real agent method over a fake
admin client): bank = pos_card_total → 1 red; default bank 0 → 2 red; write 'balanced' → 1 red.

**Gates:** scoped tsc 0 · vitest agents+pos (28 files / 314 tests) green · eslint 0 errors · canon pass.
(One transient tsc error — `@types/ws` missing from node_modules mid-run, another worker's npm
install — cleared on re-run with no change from me.)

---

## P4 — Export routes: canonical business resolution, read errors

- `api/pos/timesheets/export` — local `getBid` trusted `user_active_business` as-is. That row is
  browser-writable (RLS checks only user_id), so a signed-in user could aim it at another business
  and download that business's staff pay. Now imports the canonical `@/lib/auth/get-bid`, which only
  returns a business the user owns or is a POS user of (`userCanUseBusiness`); otherwise falls back to
  the user's own oldest active business. Sibling in the same route: `timesheetsQ.error` /
  `membersQ.error` were unread (empty payroll file on failure) → now 500.
- `api/staff/payroll/[id]/export` — `linesQ.error` unread (valid-looking CSV with no staff) → 500;
  also `runQ.error` (was masquerading as 404) → 500; `bizQ.error` logged (name falls back).
- Response shape: new 500s only on read failure; consumers are in-repo download links.

**Sweep:** routes calling `recordDataExport` = 5. After this phase: 2 canonical getBid, 0 local
getBid; `business/export` resolves via an explicit owner check on `businesses`; `account/export`
is user-scoped; `security/export-seen` is the beacon (P5).

**Mutation checks:** restore the local trusting getBid → 1 red ("foreign business" export resolved to
the victim); drop `linesQ.error` check → 1 red.

**Gates:** scoped tsc 0 · vitest (2 files / 5 tests) green · eslint clean · canon pass.

---

## P5 — Browser-built staff CSV exports hooked into the export alarm

The three staff CSVs built in the browser never passed through a server route, so SCAM-5's export
alarm never saw them. New shared client beacon `src/lib/security/export-beacon.ts`
(`reportBrowserExport`, fire-and-forget, keepalive) → existing `/api/security/export-seen` →
`recordDataExport` (owner activity log; large ≥20 staff rows or outside trading hours → one owner card).
- `dashboard/staff/page.tsx` `csvExport` (weekly timesheets) — kind staff, row count = sessions.
- `dashboard/staff/training/page.tsx` `downloadCSV` (training audit) — reports only when a file is
  actually produced (the function returns early on zero rows).
- `pos/timesheets/page.tsx` `exportCSV` — kind staff.
- Sibling: `dashboard/customers/page.tsx` already reported with an inline fetch that was skipped
  whenever `bid` had not loaded; migrated to the same beacon (no second copy of the call).

`/api/security/export-seen`: `business_id` may now be omitted (two of the pages do not hold it); the
route resolves it with the canonical getBid and `resolveMembership` still gates it. An explicit
foreign business_id is still 403 (tested). Additive: previously a missing id was a 400.

**Mutation checks:** removing the call from each of the three pages → 1 red each (3 runs);
reverting the route's business resolution → 1 red.

**Gates:** scoped tsc 0 · vitest (2 files / 8 tests) green · eslint 0 errors (1 pre-existing warning,
customers :140) · canon pass.

**Limit (stated, not hidden):** row counts are client-reported, so this catches the normal path, not
someone deliberately bypassing the page. The server-built payroll exports (P4 routes) record themselves.

---

## P6 — Why pos_audit_log is empty, and staff attribution on refunds/voids

**Root cause, proven against production (rolled-back DO blocks, Supabase MCP, 19 Dec 2026):**
1. `pos_audit_log` has RLS on and ONE policy — SELECT for the business owner. No INSERT policy.
   An insert as the *authenticated owner of Sip* → **sqlstate 42501** "new row violates row-level
   security policy". Every writer used the session client: `writeAuditLog` (check-permission.ts —
   used by return-engine, sale discount audit, sessions, products, verify-override) and the direct
   inserts in `sales/[id]/refund`, `sales/[id]/void`, `refund-unlinked`, …; `writeAuditLog` also
   discarded the `{ error }` (Supabase resolves, never throws — the try/catch caught nothing).
2. `/api/pos/manager-override` used the admin client but wrote the approver's NAME into the UUID
   columns `performed_by` / `manager_approved_by` → **sqlstate 22P02**, error unread.
3. The void the till actually uses (`/pos/void` → `PATCH /api/pos/sales/[id]?action=void`) and the
   history-page return (`/api/pos/sales/return`) never wrote pos_audit_log at all (pos_sale_edits only).
4. No refund/void call sent the till's POS user, so there was no staff attribution to write.
Probe of the new payload shape as service role → inserted OK (rolled back).

**Fix:** `writeAuditLog` inserts through supabaseAdmin and returns/logs the error (signature kept, so
no call site changes; still non-fatal by design). New `tillStaffId()` (check-permission.ts, built on the
existing `getPosUser`) records a POS user only if active in THIS business. Wired the existing writer
on: `sales/[id]/refund`, `sales/[id]/void`, `refund-unlinked` (direct inserts replaced),
`PATCH sales/[id]?action=void` (added), `sales/return` (added, action `return`), `manager-override`
(ids not names; approver name in metadata). `/api/pos/returns` now validates `pos_user_id` before it
reaches return-engine (it was passed raw into `pos_returns.processed_by` and the audit row).
Clients send the logged-in POS user (`src/lib/pos/till-user.ts`, reads localStorage `aria_pos_user`,
same source the terminal uses for served_by): ReturnModal, history inline return, /pos/void.

**Sale path:** not touched. `pos/sale/route.ts` already awaited `writeAuditLog` for discounts; that
call now succeeds instead of being RLS-rejected — same single awaited DB write, no new call.

**Sweep:** pos_audit_log writers = 13 call sites. Through the fixed writer now: 11. Still direct
session inserts (outside refund/void scope, listed not changed): `sales/[id]/reprint`,
`sales/[id]/reopen`, `sale-items/[id]/move`, `sale-items/[id]/comp`, `cart-line-actions` — **these
are still RLS-rejected today**; a one-line move to `writeAuditLog` each, recommended next.

**Mutation checks:** writer back on the session client → 1 red; error ignored → 1 red; tillStaffId
skips the business check → 1 red; PATCH void without the writer call → 2 red.

**Gates:** scoped tsc 0 (incl. every writeAuditLog caller) · vitest pos+security+agents+staff
(92 files / 608 tests) green · eslint clean · canon pass.

**Discovered (not fixed — outside scope, recorded for a later sprint):**
- `PATCH sales/[id]?action=void` restores stock BEFORE the status update and does not read the update
  error — the ordering bug `sales/[id]/void` already fixed (BUGFIX-POS-4 FIX 5).
- `/api/pos/manager-override` compares a plaintext `pos_users.manager_pin`; no in-repo UI caller found.
- `PosPermissions.max_refund_amount` (per role) is enforced nowhere.
- `pos_returns` / `pos/sales/return` price refunds from client-sent `unit_price` in return-engine
  (`/api/pos/returns`); the P1 limit is checked on the same figure that is refunded, but the price
  itself should come from the original sale line.
- Age-verification modal double-tap (see P2).
