# RUN-FIX-MONEY-1 — money-path fixes (autonomous, branch `fix-money-1`, NOT pushed)

> Summary at the top is rewritten at the end of the run. Phases below are appended as they land.

## SUMMARY

_(written at end of run)_

---

## PREFLIGHT — premises checked live (2026-12-20)

| # | premise in the sprint | live finding |
|---|---|---|
| 1 | Sunday 2.0× in roster + payroll vs award table | TRUE. `roster.ts` PENALTY_MULTIPLIERS.sunday = 2.00 (INTEL-COMPUTE-3 copied payroll), `payroll.ts` hard-codes `2.0`; `award-rates.ts` says retail 1.50, hospitality 1.75. Payroll also hard-codes 1.25 / 2.25 / 1.15 (evening, not in the table). |
| 2 | approval writes email into uuid | TRUE. `api/staff/payroll/approve/route.ts` passes `approved_by: user.email`; `payroll_runs.approved_by` is `uuid`. The error IS checked (approvePayrollRunOnce → 500), so the route has been returning 500 on every approval — not silently wrong, but always failing. `[id]` route already uses `user.id`. |
| 3 | bank_account vs bank_account_number | TRUE. UI + PATCH routes write `bank_account_number`; `buildPayrollRun` reads `bank_account` only. Live: 6 staff, 0 rows with either column set. `businesses` has **no** bank columns at all (`information_schema`: no `bsb`/`account` column anywhere but `staff_members`), so the ABA route's `select('name, abn, bank_bsb, bank_account')` errors, `biz` falls to `null`, and the header is written with `000-000` / `000000000`. |
| 4 | labour_demand_forecast 0 rows, 1.5 into integer | to verify in its phase |
| 5 | roster empty state no link | to verify in its phase |
| 6 | holidays end 2026 | TRUE — six copies, every one ending 2026: award-rates.ts, roster.ts, payroll.ts (month/day rules), external-apis.ts, schedule-agent.ts, waste-elimination-agent.ts, plus generate-purchase-orders route. award-rates' list also carried `2026-06-01` (WA Day / ACT Reconciliation Day) as a VIC holiday and missed VIC's real King's Birthday `2026-06-08`. |
| 7 | TS-DEFECT-1 | to verify in its phase |

`businesses.business_state` exists (live: 2 rows `VIC`, 4 `null`); `businesses.industry` exists (`cafe` ×3, `liquor` ×2, null ×1).

**Gate note (applies to every phase).** Full-project `tsc --noEmit` cannot complete on this box
while other agents share the 8 GB: at `--max-old-space-size=4096` it dies with *JavaScript heap out
of memory* (needs > 4 GB), and at 6144 the kernel OOM-kills it (exit 137). Each phase is instead
type-checked with `tsconfig.fixmoney.json` (extends the repo tsconfig, `files` = every changed file;
the program resolves ~1,260 files transitively). That is **narrower than the full gate** — it proves
the changed files and everything they import, not every file that imports them. A full `tsc` is
attempted again at the end; its result is recorded in the summary. `npm run build` skipped per
the sprint instruction.

---

## PHASE 1 — one official public-holiday table, with an honest end

- **files**: `src/lib/au-public-holidays.ts` (new), `src/lib/au-public-holidays.test.ts` (new),
  `src/lib/staff/award-rates.ts`, `src/lib/agents/schedule-agent.ts`,
  `src/lib/agents/waste-elimination-agent.ts`, `src/lib/aria/venue-clock.ts`,
  `src/lib/inventory/supplier-payment-details.test.ts`
- **what**: per-state table — 2026 + 2027 every state (Fair Work 2026/2027 pages; NSW 2027
  cross-checked on nsw.gov.au), 2028 **VIC only** (business.vic.gov.au 2028 page). Fair Work's 2028
  page returned an error and NSW lists 2027 only, so **2028 for ACT/NSW/NT/QLD/SA/TAS/WA is UNKNOWN,
  not ordinary**. `isAuPublicHoliday(date, state)` → `true | false | null`; `null` outside a state's
  coverage and for VIC's AFL-Grand-Final-eve Fridays in 2027/2028 (not fixed until the AFL fixture).
  Part-day (Christmas Eve / NYE evenings) and regional days are recorded but are not whole-day
  statewide holidays.
  Sources are cited in the file header. **Transcription caveat:** the pages were read through a
  fetch summariser; every date was sanity-checked against the calendar rule it follows (Easter
  2027-03-28 / 2028-04-16, 2nd-Monday King's Birthday, 1st-Tuesday Melbourne Cup, weekday
  substitutes) and a test asserts every row is a real calendar date — but a human spot-check of the
  2027 table against the Fair Work page is worth five minutes.
- **migrated to it**: award-rates `PUBLIC_HOLIDAYS` (VIC; also served by `/api/staff/award-rates`
  and read by supplier-payment-details' timing check), schedule-agent, waste-elimination-agent,
  venue-clock (adds the official per-state days after the 2026 trading-events loop, de-duped by date).
- **test changed (standing table)**: supplier-payment-details asserted 2027-03-02 was "unknown"
  because the list ended in 2026. Now known/clear; the "past the list" assertion moved to 2029.
  Reason written in the test.
- **sweep**: holiday copies found 8 (award-rates, roster.ts, payroll.ts, external-apis
  `AU_HOLIDAYS_2026`, schedule-agent, waste-elimination-agent, generate-purchase-orders route,
  venue-clock FIXED_OCCASIONS). Migrated here: 4. roster.ts + payroll.ts → Phase 2 (they need state
  + the unknown path). **Left, listed:** `external-apis.ts AU_HOLIDAYS_2026` and
  `api/aria/generate-purchase-orders` `AU_HOLIDAYS_2026` — both are trading-*uplift* tables (EOFY,
  AFL GF, Christmas Eve with hand-set `impact`/`uplift` multipliers). Extending them to 2027 would
  mean inventing uplift numbers (GROUNDING-TEETH); they are forecasting inputs, not pay.
- **mutation**: (a) `isAuPublicHoliday` returning `false` instead of `null` past coverage → 1 test
  red; (b) award-rates `PUBLIC_HOLIDAYS` restored to the old literal → 2 tests red. Restored, green.
- **gates**: scoped tsc 0 · eslint 0 on changed files · vitest 403 files / 3,349 tests green.
- **discovered**: `waste-elimination-agent.ts` selects `businesses.state`, which does not exist
  (`business_state` does) — the select errors, `biz` is null, and the weather fetch never runs.
  Not money; not fixed here; listed for a later sprint.
