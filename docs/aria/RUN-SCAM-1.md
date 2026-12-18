# RUN-SCAM-1 — till fraud watch + daily money check (watch-and-warn only)

Founder, 19 Dec 2026: "build them all" (scam/fraud protection). This slice: SCAM-1 (till fraud
watch) and SCAM-2 (daily money check). **Nothing here blocks, moves money, messages staff or
customers, or changes schema.** Local commits only, no push (coordinator instruction).

## Summary

**2 phases done, 0 parked as phases, 2 local commits (not pushed — coordinator instruction).**
Both checks ride the existing daily reconciliation cron (h20), each in its own try. No new cron,
no DDL, no LLM call, nothing blocked, no money moved, nobody messaged. Owner hears via ONE card per
business per day per check, through createDecision, `domain: money`.

Three things to know:
1. **Card testing cannot be watched yet** — nothing records a declined card attempt. Said as
   "cannot check" on every run; building it needs a table + a writer on the payment path (PARKED).
2. **Live data already has two things the watch will flag:** 2 Sip sales voided after a tender was
   recorded ($15.00, $14.00) and 1 refund with no sale behind it. Staff attribution for refunds is
   unknown today: pos_audit_log has 0 rows.
3. **URGENT finding, not fixed (money figure, outside slice):** `ReconciliationAgent` writes
   `daily_reconciliations.bank_deposits_total = pos_card_total` when a Basiq connection exists
   ("approximation") and 0 when none — a fabricated bank figure in a money table (GROUNDING-TEETH).
   The new money check does not read that column.

## Preflight (live, 19 Dec 2026)

- **Existing code, extended not duplicated:** `src/app/api/cron/reconciliation/route.ts` (daily,
  dispatch slot h20) already hosts the ReconciliationAgent and the POS-INTEGRITY-1 payment-drift
  check, each in its own try. Both new checks ride there — **no new cron**.
  `src/lib/aria/radar/loss-detector.ts` has no refund/void logic (margin/slow-day/lapsing/reviews
  only). No refund/void/card-testing anomaly code existed anywhere (grep, 0 hits).
- **Owner card path:** `src/lib/decisions/createDecision.ts` (SPINE-1 choke point). Dedupe guard
  pattern copied from `src/lib/inventory/invoice-dock-review.ts`.
- **Live tables** (information_schema): `pos_sales` (status, original_sale_id, parent_sale_id,
  last_edited_at, pos_user_id), `pos_sale_payments` (amount_cents = cents), `pos_audit_log`
  (action, performed_by, pos_user_id — no CHECK on action), `business_hours` (0=Sun),
  `pos_returns`, `daily_reconciliations`, `bank_transactions`, `basiq_connections`.
  `aria_autopilot_actions` CHECKs: domain ∈ money|people|growth|supply|compliance, priority ∈
  urgent|important|routine.
- **Live data:** pos_sales completed 1808 · voided 102 · refunded 1 · draft 2. pos_audit_log **0
  rows** although four POS routes insert into it (they log the error and carry on). pos_returns
  0. bank_transactions 0. Sip has business_hours (Sun closed).

## PHASE 1 — SCAM-1 till fraud watch

- **files:** `src/lib/pos/till-fraud-watch.ts` (pure rules + card), `src/lib/pos/till-fraud-watch-run.ts`
  (reads + one createDecision), two test files, `src/app/api/cron/reconciliation/route.ts` (+15, own try).
- **What it flags, for yesterday's trading day in the venue's timezone:**
  refund with no original/parent sale · refund outside trading hours (named separately if within
  60 min of close) · one person with ≥3 refunds that are ≥60% of the day's attributed refunds ·
  sale voided after a tender was recorded. One card per business per day, `domain: money`,
  `kind: till_fraud_watch`, urgent for money-out patterns (orphan refund, paid void), important otherwise.
  Every figure carries a FigureReceipt (source, window, computedAt, kind).
- **Thresholds:** orphan refunds, refunds while shut and paid voids flag at **one** — each is a
  specific event the owner can check in a minute, and the whole point is that one is enough to
  matter. Concentration uses two thresholds together so a sole cashier on a quiet day is not flagged
  for doing two refunds. These are explicit heuristics, stated in the card, not a statistical claim.
- **Cannot check, said as such:** card testing (no table or route records a declined attempt —
  grep "declin" over api/pos, lib/pos, webhooks: 0) · refunds outside hours when hours are unset ·
  who did a refund when it has no audit row (live today: pos_audit_log has 0 rows).
- **Live evidence (read-only SQL, Sip):** 1 refund with no sale behind it (15 Jun 2026, $0.00) and
  **2 voids with tenders recorded ($15.00, $14.00)**. Both voids have `last_edited_at` null — they
  came through a void writer other than `pos/sales/[id]/void`. The first draft keyed voids on
  last_edited_at only and would have missed both; fixed to fall back to created_at, and a test pins it.
- **sibling sweep:** void writers that set status voided: 4 routes (`sales/[id]/void`, `sales/[id]`,
  `sales-history/[id]`, `splits/[id]/void` — the last is pos_sale_splits) + create-sale; handled by the
  created_at fallback. Refund writers: 3 (`sales/[id]/refund` → parent_sale_id, `sales/return` via
  return-engine → original_sale_id, `refund-unlinked` → neither). Orphan rule checks both link columns.
- **mutation checks:** orphan rule ignoring parent_sale_id + paid-void `>= 0` → 2 red; dedupe guard
  disabled → 1 red; void fallback changed to `not.is.null` → 1 red.
- **gates:** scoped tsc 0 · vitest 18/18 · eslint 0 · canon rail pass (`--working-tree`, files `git add -N`).
  Full `npm run build` not run (memory-tight sandbox; coordinator instruction: scoped tsc). Hook did not run (no push).
- **Canon rail note:** the first draft tripped `ad-hoc-revenue-sum` (a `total_amount` + `.reduce` in one
  file). It was summing **refund magnitudes**, not revenue, and no canonical refund-sum helper exists.
  The runner now maps the row's negative total to a positive `refunded` field at the boundary and the
  pure module sums that. Recorded here because a rail that passes after a rename should be read with
  that in mind — the sum is money out, and revenue is untouched.
- **NOT done:** PostgREST `.or(...)` filter not exercised against live (no `.env.local` here) —
  equivalent SQL run instead. Not exercised through the owner UI. No record of declined card attempts
  (PARK — needs a writer on the payment path plus a table: DDL + sale path).
- **discovered:** pos_audit_log has 0 rows. Its writers' columns all exist, so the likelier reading is
  that the manager-PIN refund/void routes have not been used and the 102 voids came through other
  writers that do not audit — unverified. Either way refunds/voids have no staff attribution in
  production today, so the concentration rule will report "unknown" until they do.

## PHASE 2 — SCAM-2 daily money check

- **files:** `src/lib/pos/daily-money-check.ts` (pure compare + card), `src/lib/pos/daily-money-check-run.ts`
  (reads + one createDecision), `src/lib/pos/daily-money-check.test.ts`, cron route (+13, own try, after the agent).
- **Sources:** till = `getRevenueSnapshot` (canonical) + tender split reused from the agent's
  `daily_reconciliations` row for the same day · bank = `bank_transactions` credits, only when a
  `basiq_connections` row is active AND the feed has data past the window · Xero = `xero_sync_history.total_sales`
  for the day, only when `pos_oauth_integrations` xero is active. Missing → "unknown — not connected" /
  "not sent to Xero yet" / "feed has nothing after …", never $0.
- **Bank timing:** card takings for D are compared with credits dated D+1..D+3, checked only once those
  days have passed (D = today − 4). Only a SHORTFALL is a finding (credits include other deposits).
  Tolerance max($5, 3%) so merchant fees netted from payouts are not flagged; stated in the card.
- **Xero:** flagged beyond $1 either way.
- **Live state today (Sip):** no bank feed (basiq_connections 0, bank_transactions 0), no Xero
  (pos_oauth_integrations has no xero row, xero_sync_history 0). So the check will report unknown for
  both and raise no card — mechanism proven on fixtures only.
- **sibling sweep:** bank readers of bank_transactions: 7 files (api/integrations/basiq/*, daily-briefing,
  cash-flow analysis, aria-tools) — none compares to takings; no existing till-vs-bank-vs-Xero check.
  Reconciliation agent's bank figure deliberately not read (see summary).
- **mutation checks:** bank shortfall → abs() → 1 red; tolerance without the 3% → 1 red; missing bank as
  known $0 → 1 red; stale-feed freshness check removed → 1 red.
- **gates:** scoped tsc 0 · vitest 28/28 (both phases) · eslint 0 · canon rail pass. Full build not run;
  hook not run (no push).
- **NOT done:** no live run of either runner (no `.env.local` in this sandbox); not seen in the owner UI.
  Card wording is new owner-facing copy — review it.
- **discovered (for later sprints):**
  - `api/pos/xero-sync` cuts the day at **UTC** midnight (`${syncDate}T00:00:00.000Z`), so once Xero is
    connected the Xero total will differ from the till's local day and this check WILL flag it. The flag
    is true (books and till disagree); the fix is in the sync, not here.
  - `getRevenueSnapshot` uses Melbourne boundaries regardless of business timezone; tender split from the
    agent uses the same. Consistent with each other; wrong for a non-Melbourne venue.
