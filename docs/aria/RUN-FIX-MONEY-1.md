# RUN-FIX-MONEY-1 — money-path fixes (autonomous, branch `fix-money-1`, NOT pushed)

> Summary at the top is rewritten at the end of the run. Phases below are appended as they land.

## SUMMARY

**11 phases done · 0 parked · on `fix-money-1` (NOT pushed). main 46ae73c merged in.**
P1 `6c92824` holidays · P2 `dc4f882` award table wiring · P3 `9bfd29f` approval uuid · P4 `1b652c8`
bank/ABA · P5 `0a3c27f` forecast headcount · P6 `84f1496` roster link · P7 `f1309e0` TS-DEFECT-1 ·
P8 `33c8acb` **verified award rates, never below the award** · P9 `81a17e7` tax-free threshold saves ·
P10 `0f4282e` OT/weekend once per hour · P11 (see git log) SMS times.
**Full-project tsc 0**, vitest 3,989 green, eslint 0, canon rail pass on the merged tree.

**The three things to know**
1. **Pay now comes from the CURRENT awards, read 2026-12-20 from the Fair Work award library**
   (Retail MA000004, Hospitality MA000009, Restaurant MA000119, Fast Food MA000003), by employment
   type, every hour at no less than the award. P2's lowered Sunday is superseded. The old table was
   stale (Level 1 $23.23 vs $27.81 now; 1.15× "evening" under-paid retail's 125%). Anything unknown —
   employment type, which award, classification level, holiday status, an unreadable cell — is paid at
   the HIGHER rate and flagged on the roster card and the payroll page. Three cells could not be
   verified (hospitality/restaurant public-holiday OT; hospitality/restaurant casual OT) → never below
   2.0×. Rate table with sources: PHASE 8.
2. **Cafés are probably on the Restaurant award, not Hospitality** — the engine treats a café as
   "Restaurant or Hospitality, not confirmed" and pays the higher. Setting the award per business is
   a product decision (and probably a column).
3. **The ABA file still refuses for every business** until the business bank columns exist (PARKED
   P4-a, DDL). Payroll approval works now (it 500'd on every attempt before).

**Parked**: P4-a business bank columns (DDL). **Earlier parks now resolved**: P2-a (→ P8), P4-b (→ P9),
the "17pm" SMS (→ P11). **Correction for CLAUDE.md**: TS-DEFECT-1's table — 2 of its 3 writers write
`aria_actions`, not `aria_autopilot_actions`.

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

---

## PHASE 2 — roster costing and payroll read the ONE award table (by award + state)

- **files**: `src/lib/staff/award-rates.ts` (+`evening`, `AwardKind`, `awardKindFor` moved here,
  `awardDayOf`, `awardMultipliers`), `src/lib/staff/roster.ts`, `src/lib/staff/payroll.ts`,
  `src/lib/staff/roster-price.ts`, `src/lib/staff/roster-price-load.ts`,
  `src/lib/staff/roster-cover.ts`, `src/lib/staff/roster-underpay.ts`,
  `src/app/api/staff/roster/price/route.ts`, `src/app/api/staff/roster/price/ledger/route.ts`,
  `src/app/dashboard/staff/payroll/page.tsx`, tests: `roster-price.test.ts`,
  `roster-underpay.test.ts`, `payroll-penalty.test.ts` (new).
- **what changed in money terms**
  - Sunday: roster preview and payroll were 2.00×; now the table's **1.50× (retail)** or
    **1.75× (hospitality)** by `businesses.industry` (`awardKindFor`: café/restaurant/bar… →
    hospitality, else retail). **Sunday pay in a payroll run goes DOWN** vs. before this sprint for
    retail (−25 % of the loading) and hospitality (−12.5 %). That is what the sprint ordered (the
    table is the source of truth) — but see PARKED P2-a: the table's values themselves are unverified.
  - Public holidays: payroll's own month/day rules (no Easter, no King's Birthday, no substitute
    days, Melbourne Cup paid in every state) → the official per-state table by
    `businesses.business_state` (null → VIC, which is what every caller assumed before).
  - Day boundary: payroll read the shift's day from the UTC timestamp and the hour from the server
    clock, so a 9 am Sunday shift in Melbourne (22:00 Saturday UTC) was paid as Saturday. It now
    uses `businesses.timezone` (via `date-au.businessNow`; null → Melbourne). Sibling fix in the same
    function — logged, tested.
  - Evening 1.15× (weekday 18:00–06:00) is unchanged in value; it moved into the table as
    `evening` so no multiplier is hard-coded in payroll. Not award-verified (see P2-a).
  - Past the holiday table: roster price card → that shift's cost is **unknown** (null, like an
    unknown rate) with `holiday_unknown: true`; stored roster cost and payroll keep the calendar-day
    rate but carry the flag (`ShiftEntry.holiday_unknown`, `PayrollLineItem.holiday_unknown_dates`),
    and the payroll page shows "Public-holiday status unknown — check before approving" with the dates.
- **decisions (standing table)**: two plausible handlings of an unknown-holiday date in payroll —
  (a) refuse the run, (b) pay the calendar-day rate and flag it. Took (b): preserves existing
  behaviour, revertible, and the flag is visible on the run before approval. Stored roster
  `cost_cents` stays a number (making it nullable ripples into `pos_rosters` totals and the roster
  page) — flag instead.
- **tests changed (standing table)**: `roster-price.test.ts` Sunday at 2.00× → 1.50× (retail
  default) and the totals/costliest order that follow; `roster-underpay.test.ts` "unsaved Sunday
  edit" now prices under the hospitality context the check uses (4375 c/h, still ok). Reasons in
  the test files.
- **sweep**: hard-coded penalty multipliers outside award-rates.ts after the change: **0** (grep
  for Sunday/penalty literals 2.0/1.5/1.75/1.25/2.25/1.15 — only comments remain). `paidHourlyCents`'
  1.5/2 overtime literals → `PENALTY_MULTIPLIERS.overtime_1/2`; `applyOvertimePenalty`'s `!== 1.0`
  → `PENALTY_MULTIPLIERS.weekday`. `rankCover` (sick-cover cost) now takes the context too.
  **Listed, not changed:** `api/staff/award-rates/route.ts` (the calculator endpoint) already reads
  the table but uses the VIC list and `new Date(date).getDay()`; it has no unknown path.
- **mutation**: (a) payroll Sunday forced back to 2.0 → 3 red; (b) roster ignores the business's
  award (always retail) → 2 red; (c) payroll ignores timezone → 1 red. All restored, green.
- **gates**: scoped tsc 0 (changed files + roster/payroll/award-rates routes + card view) ·
  eslint 0 · vitest 3,357 green.
- **PARKED P2-a (money — founder decision)**: the award table's VALUES. Hospitality Sunday 1.75 is
  the casual rate under the Hospitality Award as commonly published (full/part-time 1.50), and the
  table has no employment-type dimension, no casual loading, and no Saturday-casual split. The
  evening 1.15 has no award citation. This sprint made everything read the table; whether the table
  is right needs the current Fair Work pay guides (MA000004 retail, MA000009 hospitality) and a
  decision on casual vs permanent. Nothing here is an award-compliance statement (M165 open).
- **discovered**: payroll's penalty is `total_pay_cents × (multiplier − 1)`, and
  `timesheets/route.ts` already folds an hours-based OT bump into `total_pay_cents` — so a weekend
  shift with OT gets the weekend loading on the OT bump too. Pre-existing; not changed (money).

---

## PHASE 3 — payroll approval records the approver's user id

- **files**: `src/app/api/staff/payroll/approve/route.ts`, `src/app/dashboard/staff/payroll/page.tsx`,
  `src/app/api/staff/payroll/approve/approved-by-uuid.test.ts` (new)
- **premise, live**: `payroll_runs.approved_by` is `uuid`; the route wrote `user.email`. Proven
  against production without writing: `explain update payroll_runs set approved_by =
  'owner@example.test' where false` → **ERROR 22P02 invalid input syntax for type uuid**. Because
  `approvePayrollRunOnce` checks the flip error, every approval via this route has returned 500 —
  and the payroll page discarded the response, so the owner saw nothing happen. Live:
  `payroll_runs` has **0 rows**, so no historical run was affected.
- **fix**: `approved_by: user.id` (what the `[id]` PATCH route already writes); the page now
  alerts the server's error instead of discarding it (sibling silent failure).
- **sweep**: `approved_by` writers across `src/`: 10 call sites. All others write `user.id` /
  a uuid, or target text columns (`staff_leave`, `aria_agent_actions`, `purchase_order_drafts`,
  `social_posts` are `text`). 1 fixed, 0 others needed.
- **mutation**: `user.email` restored → the new test goes red (500 instead of 200). The test's
  fake rejects a non-uuid the same way the column does; the column's behaviour itself is proven by
  the `explain` above.
- **gates**: scoped tsc 0 · eslint 0 · vitest staff 92 green.

---

## PHASE 4 — staff bank account read from both columns; ABA never carries a fake business account

- **files**: `src/lib/staff/payroll.ts` (`staffAccountNumber`, `abaBusinessAccountProblem`,
  `generateABA` refuses), `src/app/api/staff/payroll/aba/route.ts`,
  `src/app/dashboard/staff/payroll/page.tsx`, tests `src/lib/staff/payroll-bank.test.ts`,
  `src/app/api/staff/payroll/aba/refuse-fake-account.test.ts` (new)
- **premise, live**: staff profile (`dashboard/staff/[id]`) and `PATCH /api/staff/members/[id]` write
  `bank_account_number`; `buildPayrollRun` read only `bank_account`. 6 staff, 0 with either set —
  no run was ever affected. `businesses` has **no bank columns at all**; the ABA route selected
  `bank_bsb, bank_account` from it, the read errored unchecked, `biz` became `{ name: 'Business' }`
  (the real name was lost too) and the header + every trace record got `000-000` / `000000000`.
- **fix**
  - Payroll snapshot `bank_account` = `bank_account_number` first, then `bank_account` (trimmed;
    empty → null). The line-item key is unchanged, so `pay-safe.ts` screening and the page's
    "has banking" check read the same field.
  - `generateABA` throws instead of defaulting; `abaBusinessAccountProblem` names why. The route
    selects only real columns (`name, abn`), checks the error, and — since no business account is
    stored anywhere — answers **409, plain text** ("Can't create the bank file: your business's own
    bank account (BSB and account number) isn't recorded in Aria yet…"). The page opens this route
    with `window.open`, so the owner reads the sentence. `aba_generated_at` is no longer stamped on
    a refusal, and its write error is now checked.
  - Sibling, same flow: the payroll page's "Save" for staff banking sent `bank_account`, which the
    members PATCH route does not write → the account number was silently dropped while the BSB
    saved; and because `GET /api/staff/members` returns no bank fields, the form started empty and
    `e.bsb || null` could overwrite a stored BSB with null. Now sends `bank_account_number`, only
    the fields the owner filled, and alerts the server's error.
- **PARKED P4-a (DDL — founder/Claude-in-chat)**: a home for the business's own account, e.g.
  ```sql
  alter table public.businesses
    add column payroll_bank_bsb text,
    add column payroll_bank_account text,
    add column payroll_bank_account_name text,
    add column payroll_apca_user_id text;   -- APCA/DE user id the bank issues for ABA uploads
  ```
  (names illustrative — not applied, not committed as a migration). Until then the ABA file is
  refused for every business. When it lands: select those columns in the ABA route into
  `business.bank_bsb / bank_account` (one line), and add a settings field behind step-up.
- **PARKED P4-b**: `PATCH /api/staff/members/[id]` silently ignores `tax_free_threshold` (not in its
  field lists) — the payroll page's tax-free checkbox has never saved. Tax/personal data; changing
  what that route writes is a decision, not a sweep.
- **sweep**: readers of `staff_members.bank_account` / `bank_account_number`: 9 sites — payroll.ts
  (fixed), payroll page (fixed), staff/[id] + members/[id] routes and sensitive-change.ts (already
  handle both), staff route field lists (both present), pay-safe.ts (reads the snapshot key). Writers
  of `businesses.bank_*`: 0 (the column never existed).
- **mutation**: (a) `staffAccountNumber` reads only `bank_account` → 2 red; (b) `'000-000'`
  default restored in `generateABA` → 1 red; (c) ABA route reverted → its test red. Restored, green.
- **gates**: scoped tsc 0 · eslint 0 · vitest (staff + security) 232 green.
- **not done**: the ABA header's other fields (APCA user id, BSB formatted `999-999`, field widths)
  were not audited against the CEMTEX spec — the refusal means no file is produced today anyway.

---

## PHASE 5 — labour_demand_forecast: the writer fits the integer column

- **files**: `src/lib/agents/labour-optimisation-agent.ts` (`requiredHeadcount`, upsert error
  checked), `src/lib/agents/labour-forecast-headcount.test.ts` (new)
- **premise, live**: `labour_demand_forecast` 0 rows; `required_staff_count` is `integer`; the agent
  wrote `max(minimumStaff, roundToHalf(x))` (1.5, 2.5 …). Proven against production without writing:
  `json_populate_recordset(null::labour_demand_forecast, '[{"required_staff_count":1.5}]')` →
  **22P02 invalid input syntax for type integer: "1.5"** (PostgREST takes the same JSON path; a bare
  SQL literal 1.5 would silently round, which is why a plain `explain insert` does not show it).
  The batch upsert's error was discarded, so any 100-row batch with a half failed whole.
- **fix**: the column is a headcount → `requiredHeadcount()` rounds UP to whole people (1.5 demand
  = 2 people on the floor; float noise is not another person). `optimal_labour_cost` (numeric) is
  still computed from the fractional staff-hours, unchanged. Upsert errors now go into the agent's
  `errors` (logged via `logRun`).
- **decision (standing table)**: alternatives were (a) round to nearest, (b) store the fraction in
  another existing column. No numeric "required staff" column exists (`actual_staff_count` is numeric
  but means actuals), so (b) would mislabel data. Ceil chosen: under-rostering is the costlier error,
  and the agent's own over/under comparison already allows ±0.4.
- **sweep**: other integer columns this agent writes: `labour_optimisation_actions.target_hour_*`
  (whole hours — fine), `agent_settings.auto_approve_below_cents` (not written fractional). 0 other
  fixes. Its other `.insert`s still discard errors — listed, not changed (outside the commission).
- **mutation**: `requiredHeadcount` returns its input → test red. Restored, green.
- **gates**: scoped tsc 0 · eslint 0 · vitest agents+staff green.
- **not verified**: that the agent actually runs nightly for any business (no row was ever written,
  so its cron path is unproven end to end). No production write was made to test it.
- **discovered (not money, not changed)**: the early-finish SMS text says `block.start_hour + 'pm'`
  with 24-hour values ("17pm"); in auto mode it is sent to staff. Message wording → PARK for review.

---

## PHASE 6 — roster empty state links to the staff page

- **files**: `src/components/staff/RosterGrid.tsx`, `src/components/staff/roster-grid-empty.test.ts` (new)
- **premise, live**: TRUE — `RosterGrid.tsx` rendered "No active staff found. Add staff members
  first." as plain text. `/dashboard/staff` exists (`src/app/dashboard/staff/page.tsx`).
- **fix**: "Add staff members first." is now a `next/link` to `/dashboard/staff` (sage `#7FB897`).
- **verify — rendered, not source**: this repo's vitest cannot parse `.tsx` (`jsx: preserve`), so
  the test compiles the real component with esbuild (react/next external), renders it with
  `renderToStaticMarkup`, and asserts `<a href="/dashboard/staff">Add staff members first.</a>` and
  no `undefined`/`NaN`. Not checked in a browser.
- **sweep**: "Add/Create … first" empty states across components/dashboard: 10 hits; all others
  already link/button, or are in warehouse (parked). 0 further changes.
- **mutation**: link removed → test red. Restored, green.
- **gates**: scoped tsc 0 · eslint 0 · vitest green.

---

## PHASE 7 — TS-DEFECT-1: the status writers, reviewed against the live DB

- **files**: `src/app/api/cron/send-scheduled-campaigns/route.ts`,
  `src/app/api/aria/action-feedback/route.ts`, `src/lib/aria/hypothesis/outcome-learning.ts`,
  `src/lib/decisions/createDecision.ts` (comment), `src/lib/decisions/autopilot-status-rail.test.ts` (new)
- **premise, live — PARTLY WRONG (the code wins)**: the CHECK is as CLAUDE.md says, and
  `aria_autopilot_actions` has 0 `completed` rows (pending 1,961 · expired 174 · executed 5 ·
  approved 2 · rejected 1). But **only one** of the three listed writers targets that table:
  | writer | table | verdict |
  |---|---|---|
  | `cron/send-scheduled-campaigns` `.insert` (sequence_skip) | `aria_autopilot_actions` | **rejected by CHECK** — never written |
  | `aria/action-feedback` `.update` | **`aria_actions`** | no CHECK on that table; `completed` is a live, read status (2 rows; read by health-signals, answer-council, `PATCH /api/aria/actions/[id]`'s allow-list) |
  | `hypothesis/outcome-learning` `.update` | **`aria_actions`** | same as above |
- **choices**
  - sequence_skip → **`executed`**: the row records something Aria already did (remaining sends
    cancelled automatically) — the same audit-row status the other 18 audit writers use (see
    createDecision.ts' DUAL-USE note). Now `'executed' satisfies DecisionStatus`, and the insert
    error is logged (non-fatal to the cron).
  - action-feedback / outcome-learning: status **unchanged** (`completed` is correct for
    `aria_actions`). Their discarded errors are now checked: the owner's feedback write returns 500
    on failure instead of `{ ok: true }`; the `aria_actions` completion and the verdict write log.
- **proof against the real constraint** (rolled-back `DO` block on production, no trigger on the
  table, count of probe rows afterwards = 0):
  `completed REJECTED 23514 … violates check constraint "aria_autopilot_actions_status_check" |
  executed ACCEPTED`.
- **rail**: `autopilot-status-rail.test.ts` scans every `src/` file for a literal status outside the
  CHECK in an insert/update/upsert on `aria_autopilot_actions`. Sweep result today: **0** (after
  the fix; 1 before). Variable statuses are not seen by it.
- **mutation**: (a) `'completed'` restored → rail red, naming the file; (b) `'completed' satisfies
  DecisionStatus` → tsc TS1360. Restored, green.
- **gates**: scoped tsc 0 · eslint 0 · vitest (decisions, hypothesis, aria/cron routes) 54 green.
- **for the main session**: CLAUDE.md's OPEN FINDINGS → TS-DEFECT-1 table is wrong on 2 of 3 rows
  (they write `aria_actions`). Not edited here (rules file); `createDecision.ts`' comment carries
  the correction.
- **discovered (not changed)**: outcome-learning's revenue verdict still filters
  `pos_sales.status != 'voided'` (RULE 6 says `= 'completed'`) and its stock verdict reads
  `pos_products.stock_quantity`, which RULE 6 lists as a trap — the stock verdict may always be
  'unknown'. Not money-path; listed.

---

## MERGE — main (46ae73c) into fix-money-1

Clean merge, no conflicts. Gates were re-run on the merged tree as part of P8 below.

---

## PHASE 8 — VERIFIED award rates by employment type; never below the award (coordinator hold on P2)

**Why:** P2 pointed pay at the unverified award-rates.ts table and LOWERED Sunday pay. The coordinator
held the merge: if a casual's rate is higher, that underpays — a wage-law risk.

- **files**: `src/lib/staff/award-pay.ts` (new: the verified tables + the per-hour engine),
  `award-pay.test.ts` (new), `roster.ts`, `roster-price.ts`, `roster-price-load.ts`, `roster-cover.ts`,
  `roster-price-card.ts`, `src/components/staff/roster-price-card-view.ts`, `payroll.ts`,
  `src/app/dashboard/staff/payroll/page.tsx`, `src/app/api/staff/roster/price/route.ts`,
  `.../price/ledger/route.ts`, `src/app/api/staff/award-rates/route.ts` (additive `verified_awards`),
  tests rewritten: `roster-price`, `roster-underpay`, `roster-cover`, `roster-price-ledger`, `payroll-penalty`.
- **live premises**: `staff_members.employment_type` exists, CHECK `full_time|part_time|casual|
  contractor|volunteer` (6 staff, all `casual`). No column records whether a casual's stored rate
  already includes the 25% loading, nor the classification level. `pos_timesheets`: 135 rows, **66
  carry the old hours-based OT bump** in `total_pay_cents`.

### THE RATE TABLE — read 2026-12-20 from the Fair Work Ombudsman award library
% of minimum hourly rate. Casual columns are as published, **inclusive of the 25% casual loading**.

| award (source, current to) | min adult hourly | FT/PT Sat | FT/PT Sun | FT/PT PH | FT/PT evening | Cas ord | Cas Sat | Cas Sun | Cas PH | Cas evening | OT FT/PT | OT casual |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Retail MA000004** — library.fairwork.gov.au/award/?krn=MA000004, to 1 Dec 2026 (PR813655) | $27.81 (Level 1) | 125 | 150 | 225 | Mon–Fri after 6pm 125 | 125 | 150 | 175 | 250 | 150 | Mon–Sat first 3h 150, after 200; Sun 200; PH 250 | 175 / 225; Sun 225; PH 275 |
| **Hospitality MA000009** — ?krn=MA000009, to 1 Jul 2026 | $25.74 (Introductory) | 125 | 150 | 225 | 7pm–12 +$2.95/h; 12–7am +$4.42/h | 125 | 150 | 175 | 250 | 125 + same $ | Mon–Fri first 2h 150, after 200; weekend 200; **PH: unknown** | **unknown** (Sch. B.2.4 read only via a summary that didn't state its base) |
| **Restaurant MA000119** — ?krn=MA000119, to 1 Jul 2026 | $25.74 (Introductory) | 125 | 150 | 225 | 10pm–12 +$2.95/h; 12–6am +$4.42/h | 125 | 150 | **175** (L3–6; Intro–L2 is 150 — level unknown → higher) | 250 | 125 + same $ | Mon–Fri 150/200 (2h); Sat 175/200; Sun 200; **PH unknown** | **unknown** (Table 7 has no casual split in the text read) |
| **Fast Food MA000003** — ?krn=MA000003, to 1 Dec 2026 (PR813654) | $27.81 (Level 1) | 125 | **150** (L2–3; L1 is 125 — level unknown → higher) | 225 | 10pm–12 110; 12–6am 115 | 125 | 150 | **175** (L2–3; L1 150) | 250 | 135 / 140 | Mon–Sat first 2h 150, after 200; Sun 200; PH 250 | 175 / 225; Sun 225; PH 275 |

Cross-check: the retail table was also read from the FWC's consolidated PDF (amendments to 9 Apr 2024) — identical
percentages. The `www.fwc.gov.au` PDFs for MA000009/119/003 were refused (403 / robots); the Fair Work
library pages were readable. **Caveat:** pages were read through a fetch summariser; every figure above is
what that read returned. A five-minute human spot-check against the four library pages is worth doing.
**The old table was badly stale:** Level 1 was $23.23 (now $27.81), and payroll's 1.15× "evening"
under-paid retail's 125% after 6pm.

### THE RULES IN CODE (award-pay.ts)
- Each worked hour is priced once, in the venue's local time: its day/time penalty, or — past 8 hours
  in the shift, on any day — its overtime rate, whichever is higher; never stacked.
- Hour rate = **max(stored rate × pct ÷ that column's ordinary %, award minimum × pct) + flat $/h**.
  The stored rate is treated as the person's ordinary rate (a casual's as loaded); the absolute floor
  catches a casual entered without the loading, or any rate under the award minimum.
- **Unknown → the higher, flagged** (roster card + payroll page show the words):
  employment type not recorded (contractor/volunteer/missing → both columns, higher paid) · award not
  confirmed (`businesses.industry` → candidates: restaurant→Restaurant; café→Restaurant **or**
  Hospitality; takeaway→Fast Food; bakery→Retail or Fast Food; bar/pub/hotel→Hospitality;
  liquor/retail→Retail; blank/other→all four) · holiday status unknown (→ public-holiday rate) ·
  an unreadable cell (→ never below **2.0×** the ordinary rate) · classification level (→ the higher
  level's column; the floor is the lowest adult classification).
- Payroll: `employment_type` for an unmatched timesheet was silently `'casual'` → now `'unknown'`.
- Roster card: new "pay_flags" lines ("N shifts: employment type not recorded — check …").

### VERIFY
- **Property test** (`award-pay.test.ts`): 480 generated shifts (4 awards × FT / casual / unknown ×
  40; weekdays, evenings, weekends, Good Friday, King's Birthday, Christmas, a 2029 date past the
  holiday table; rates $15–$42) — engine pay ≥ an independent oracle that reads the table directly,
  for the employment type's column, and **both** columns when unknown. Plus: a rate above the award is
  honoured; an unknown cell is ≥ 2.0×; candidate awards → the highest; every award carries source URL,
  as-at and read-on dates.
- **Mutation checks**: (a) pay `relative` without the award floor → red; (b) unknown employment uses
  only the FT column → red; (c) unknown-cell multiplier 1.0 → red. **(b) and (c) first FAILED TO FAIL**
  — the test imported `employmentColumns()` and `UNKNOWN_CELL_FLOOR_MULTIPLIER`, so it compared the
  mutated code with itself. Fixed to use literal columns and a literal 2.0; re-run: both red. Restored.
- **Gates (merged tree)**: **full-project `tsc --noEmit` = 0** (6 GB heap, memory free this time) ·
  eslint 0 on changed files · vitest **469 files / 3,984 tests green**.
- **Not verified**: rendered in a browser; any real payroll run (there are none). Classification
  levels, junior rates, allowances, minimum engagement, split shifts and public-holiday
  substitution agreements are NOT modelled — the engine floors at the lowest adult classification
  and says so. Not an award-compliance statement (M165).

---

## PHASE 9 — the payroll page's tax-free-threshold checkbox saves (was PARKED P4-b)

- **files**: `src/app/api/staff/members/[id]/route.ts`, `.../tax-free-threshold.test.ts` (new)
- **live**: `staff_members.tax_free_threshold` boolean, default true. The route's zod schema passed it
  through but neither field list wrote it, so `{ tax_free_threshold: false }` returned 200 and
  changed nothing — PAYG kept withholding on the tax-free scale.
- **fix**: added to the schema (`z.boolean().nullish()`) and to the boolean field list (only a real
  boolean is written; absent = untouched). The update error was already checked (→ 500); a test now
  pins that.
- **mutation**: field removed from the list → "writes tax_free_threshold" red. Restored, green.
  (First run timed out on the route's cold import — a `beforeAll` warm-up fixed the test, not the code.)
- **sweep**: other payroll-page fields the route drops: none left (bank fields fixed in P4).
- **gates**: eslint 0 · vitest members 3/3 · full tsc at the end of the run.

---

## PHASE 10 — overtime and weekend loading computed once per hour (landed inside P8)

- **already done (standing table: report, don't invent scope)**: the P8 engine prices each worked
  hour once — its day/time penalty, or, past 8 hours, `max(penalty, overtime rate)` — so loadings
  never stack, and payroll no longer multiplies `total_pay_cents` (which for **66 of 135** historical
  timesheets already carried the old hours-based OT bump) by a weekend multiplier. It also fixes the
  opposite error: rows WITHOUT the bump were paid **no overtime at all** by payroll.
- **this commit**: the never-below-award property test now generates shifts up to 12h (was ≤ 8h), so
  overtime hours are inside the property too; still 480 cases, still green.
- **tests** (`payroll-penalty.test.ts`, "P10" block): a 10h Sunday at $30 with an old $330 bumped
  timesheet pays **$480** (8 × $45 + 2 × $60 Sunday OT 200%) — not $495 (330 × 1.5, stacked); a 10h
  weekday with no bump pays $330 (8 × $30 + 2 × $45).
- **mutation**: (a) stack OT on top of the penalty (`penalty + ot`) → both P10 tests red; (b) no
  overtime (`otHours = 0`) → both red. Restored, green.
- **not changed**: `timesheets/route.ts` still stores `overtime_cents` as an informational figure;
  `roster.ts applyOvertimePenalty` is now unused (kept, legacy export).

---

## PHASE 11 — early-finish SMS times read as clock times (format only)

- **files**: `src/lib/date-au.ts` (`formatLocalHour`), `src/lib/agents/labour-optimisation-agent.ts`
  (`earlyFinishMessage`, sentence unchanged), `src/lib/agents/early-finish-sms.test.ts` (new)
- **premise**: TRUE — `block.start_hour + 'pm'` on venue-local 24-hour integers (forecast grid hours
  6–22): "Friday 17pm is looking quiet… finish at 17pm instead of 19pm?". Now "5pm … 7pm". The weekday
  is read from the date at UTC noon instead of the server's clock. No other word changed (the test
  pins the whole sentence).
- **sweep**: raw `'am'/'pm'` concatenations: 2 others, both already 12-hour (`BestTimesHeatmap.tsx`;
  `pos/agents/schedule/page.tsx` — whose `fmtHour(0)` gives "0am", out of this domain, listed).
  Private copies of the same rule in `owner-patterns.ts` / `customer-patterns.ts` — listed, not migrated.
- **mutation**: raw `+ 'pm'` restored → red. Restored, green.

---

## FINAL GATES (merged tree, after P11)
- **full-project `npx tsc --noEmit` (6 GB heap) = 0** · vitest **471 files / 3,989 tests** green ·
  eslint 0 on every changed file · canon rail pass. `npm run build` not run (per instruction).
