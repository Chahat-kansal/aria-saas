# RUN-SCAM-1 — till fraud watch + daily money check (watch-and-warn only)

Founder, 19 Dec 2026: "build them all" (scam/fraud protection). This slice: SCAM-1 (till fraud
watch) and SCAM-2 (daily money check). **Nothing here blocks, moves money, messages staff or
customers, or changes schema.** Local commits only, no push (coordinator instruction).

## Summary

_(filled at the end of the run)_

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
