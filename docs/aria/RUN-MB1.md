# RUN-MB1 — PRICED-ROSTER

Source: `docs/aria/MATCH-AND-BEAT-PLAN.md` §4 MB1. Local commits only (coordinator pushes). Gates are
SCOPED (a tsconfig over touched files) because another worker shares the tree; `npm run build` was
not run by this worker (memory) — stated per phase. The pre-push hook did not run (no push).

## SUMMARY (top)

**5 of 5 phases committed (local, not pushed). 0 parked whole; 3 parts parked inside phases. No LLM, no DDL, no messages.**
Commits: P1 `0080840` · P2–P5 see `git log --grep "MB1 phase"`. Full vitest at the end: 313 files / 2,672 tests green.
`npm run build` was NOT run by this worker (shared tree, memory) and no push happened, so the pre-push hook did not run.

The three things to know:
1. **The roster now prices itself before Publish** (owner-only card under the wage summary): wage cost,
   overtime hours, 3 costliest shifts, a "check" list for shifts paid under the lowest award level for
   their day type, and ranked sick cover when leave lands on a shift. Every number has a receipt;
   anything unknown says "unknown" and why. Publish is never blocked; nobody is contacted.
2. **Labour % and "vs forecast-ideal" will read "unknown" for every venue today**: `labour_demand_forecast`
   has 0 rows in production. Probable cause (from code + live schema): the forecast agent writes 1.5
   into an integer column and never checks the error, and its staff query names columns that do not
   exist. That is a LABOUR-1/2 (M163/M164) fix and may need DDL — parked.
3. **Award tables drift and run out in 13 days:** Sunday is 2.00× in roster/payroll and 1.50×/1.75× in the
   award table; both public-holiday lists stop at 26 Dec 2026, so no 2027 day is treated as a public
   holiday. Left as found (money); the pay check says "check", never "compliant".

Parked inside phases: D2 blocking publish · D3 cover offers to staff · sized prep/milk knock-on via
`replenishment-agent` (it writes PO drafts and has no demand-scaling input) · per-person award level (DDL).

## PREFLIGHT (read live, 19 Dec 2026)

**Canonical forecast — `labour_demand_forecast` (written by `labour-optimisation-agent.ts`).**
Decided under the standing table ("use the one the canonical engine uses"):
- `labour-optimisation-agent.ts` persists an hourly, venue-hour forecast built from
  `pos_sales.status = 'completed'` (INTEL-COMPUTE-2), with weather/holiday/event adjustments, plus a
  nightly actuals write-back. It is the only forecast anything else reads
  (`api/agents/labour/forecast`, `proposal-council.ts`).
- `aria/agents/rostering-agent.ts` has **no forecast**: it passes raw day/hour sale averages,
  bucketed in server time with `status != 'voided'` (RULE 6 violation), into a Haiku prompt.
- MB1 reads `labour_demand_forecast` only and builds no second forecast.

**Canonical cost rule — `src/lib/staff/roster.ts`** (`getPenaltyMultiplier`, `applyOvertimePenalty`,
aligned to payroll.ts by INTEL-COMPUTE-3). Rates per shift come from `resolveHourlyRateCents`
(`pay-rates.ts`), the resolver `hydrateShiftCosts` already uses; its `0` ("nothing on file") is read
as **unknown**.

**Live DB (Supabase `nxfzippunqvqsvkmwtjv`):**
| table | rows | note |
|---|---|---|
| `labour_demand_forecast` | **0** | forecast is empty in production → every labour % renders "unknown" today |
| `staff_pay_rates` | **0** | resolver falls back to `staff_members.pay_rate_cents` |
| `pos_rosters` | 203 | UNIQUE (business_id, outlet_id, week_start) |
| `staff_leave` | 1 | columns: `staff_id` (not staff_member_id) |
| `labour_optimisation_actions` | 0 | no CHECK constraints; FK business_id only |
| `aria_autopilot_actions` | — | CHECKs: status ∈ pending/approved/rejected/executed/dismissed/expired/superseded; priority ∈ urgent/important/routine; domain ∈ money/people/growth/supply/compliance; plan_id/step_index together |

**Contradictions with the plan (code wins):**
1. "the `award-rates` table" — there is no table. `api/staff/award-rates/route.ts` holds a
   hard-coded constant (`AU_AWARD_RATES`, `PUBLIC_HOLIDAYS`).
2. **Multipliers already drift (RULE 16 #4):** Sunday is 2.00 in `roster.ts`/payroll.ts, 1.50 in the
   award-rates route's retail block, 1.75 in its hospitality block. Not reconciled here (money).

**Discovered, NOT fixed (outside MB1 scope or PARK-class):**
- **Why `labour_demand_forecast` is empty (probable, from code):** the agent upserts
  `required_staff_count = roundToHalf(...)` (e.g. 1.5) into an **integer** column, and never reads the
  upsert's `error`. Also its `staff_members` select names `skills, availability_days,
  performance_score, is_active` — none exist (live `information_schema`), so `staff` is always `[]`;
  and its `staff_pay_rates` select names `employee_id, is_active` — also non-existent. Fixing changes
  the forecast's behaviour and one cure is DDL (`numeric` column) → PARKED for the LABOUR-1/2 merge
  (M163/M164). Not measured against the agent's run log; inferred from code + schema.
- `workforce-brain.ts` and `rostering-agent.ts` still use `status != 'voided'` (RULE 6).

---
## PHASE 1 — ROSTER-PRICE-ENGINE
- **files:** `src/lib/staff/roster-price.ts` (new, pure), `src/lib/staff/roster-price.test.ts` (new, 8 tests),
  `src/lib/staff/roster.ts` (+`export` on `getPenaltyMultiplier`, `applyOvertimePenalty`,
  `PENALTY_MULTIPLIERS`, `AU_PUBLIC_HOLIDAYS` — keyword only, no behaviour change).
- **what:** `priceRoster(draft, forecast, rates, history)` → per shift: hours, day type, multiplier,
  cost (canonical roster.ts rule), overtime hours; per day: cost, labour % of forecast sales, band,
  forecast-ideal cost; totals incl. delta vs ideal; 3 costliest shifts; MAPE confidence
  (≥7 days of forecast-vs-actual, else band unknown). Unknown rate → null cost; a total containing
  one is null with `known_cost_cents` beside it. Partial-week forecast → no week labour %.
- **sweep:** searched for other roster-cost multipliers: 3 copies (`roster.ts`, `payroll.ts`,
  `api/staff/award-rates/route.ts`) — engine imports roster.ts, adds none.
- **mutation:** removed the overtime_1 multiplier in `applyOvertimePenalty` → 3 of 8 tests red; restored → 8/8.
- **gates:** scoped tsc 0 · vitest src/lib/staff 8/8 · canon rail (working tree) pass · eslint clean ·
  `npm run build` NOT run (shared tree, memory) · hook did not run (no push).
- **NOT done:** weekly >38h overtime (roster.ts charges per-shift daily overtime only; adding a second
  overtime notion would disagree with the saved cost). "Forecast down because 8 bookings cancelled"
  attribution — the forecast table carries no bookings input.

## PHASE 2 — PUBLISH-MOMENT CARD
- **files:** `src/lib/staff/roster-price-card.ts` (card model: every shown figure + TRUST-1 receipt),
  `src/lib/staff/roster-price-load.ts` (server reads: forecast, 56-day history, per-shift rate via
  `resolveHourlyRateCents`, 0 → unknown), `src/app/api/staff/roster/price/route.ts` (POST, read-only,
  owner-only via `resolveMembership` + `requireOwner`), `src/components/staff/roster-price-card-view.ts`
  (view, `createElement` so the unit runner can render it — vitest cannot parse JSX under
  `jsx: preserve`), `src/components/staff/RosterPriceCard.tsx` (fetch wrapper, 700ms debounce,
  403 → renders nothing), `src/app/dashboard/staff/roster/page.tsx` (+8 lines: card under WageSummary).
- **shows:** wage cost, overtime hours, forecast sales, labour % (+ likely range when ≥7 days of
  history), delta vs forecast-ideal, the 3 costliest shifts. Publish is untouched (D2).
- **sweep:** owner-check helpers: found `resolveMembership`/`requireOwner` (access/membership.ts) and
  used them — a local `isBusinessOwner` written first was deleted before commit. Receipt builders: 1
  (`figure-receipt.ts`), reused.
- **mutation:** built every figure with `receipt: null` → untraced-figure test + render test red (2 of 11);
  restored → 11/11.
- **render check:** `renderToStaticMarkup` of the view in vitest: advisory line, receipts
  (`data-receipt-source`), "unknown", costliest list; no `undefined`/`NaN`/`null`. **NOT verified in a
  browser** (no dev server in this worker). Live state for Sip: 4 active staff all have
  `pay_rate_cents`, `labour_demand_forecast` has 0 rows → today the card will show wage cost and
  overtime with receipts and **"unknown" for forecast sales, labour % and delta**, with the reason.
- **gates:** scoped tsc 0 · vitest src/lib/staff 11/11 · canon rail pass · eslint clean · build NOT run · hook n/a.

## PHASE 3 — UNDERPAYS-NOBODY CHECK (advisory)
- **files:** `src/lib/staff/roster-underpay.ts` (new, pure), `src/lib/staff/roster-underpay.test.ts` (8 tests),
  `src/lib/staff/award-rates.ts` (new — `AU_AWARD_RATES` + `PUBLIC_HOLIDAYS` **moved verbatim** out of
  `api/staff/award-rates/route.ts`, which now imports them; GET/POST responses byte-identical),
  `roster-price-load.ts` (+ `staff_pay_rates` rows on file, `businesses.industry` → award table),
  `roster-price-card.ts` (+ `pay_checks`, `buildPayChecks`, disclaimer), `roster-price-card-view.ts`
  (+ pay-check section), `api/staff/roster/price/route.ts` (+2 lines).
- **rule:** a shift is "check" when its ordinary-time hourly pay is below (a) the lowest award level ×
  that award's multiplier for its day type, or (b) the day-type rate on file (weekend / public_holiday).
  Pay = the draft's own `cost_cents` when present (what saving / copy-last-week / templates recorded),
  else the P1 priced cost; weekday overtime premium is divided out so it cannot hide a low base.
  Unknown pay → "unknown", never "ok". Wording: "check", plus a standing disclaimer that it is **not**
  an award-compliance check (decision #3 / M165).
- **real case it catches:** copy-last-week / templates carry `cost_cents` across; a weekday cost landing
  on a public holiday or a Sunday is exactly "Sunday at weekday rate".
- **award table:** venue `industry` containing cafe/restaurant/bakery/bar/pub/hotel/… → Hospitality,
  else Retail. Sip (`industry = cafe`) → Hospitality.
- **sweep:** award/multiplier tables: 3 (`roster.ts`, `payroll.ts`, award-rates route → now lib). Used the
  award-rates one for the floor (it is the "award" table); roster.ts stays the cost rule. **Drift left
  as found** (Sunday 2.00 vs 1.50/1.75) — reconciling is a money decision.
- **mutation:** floor uses `multipliers.weekday` regardless of day type → "Sunday at weekday rate" test red
  (1 of 7); restored → green.
- **gates:** scoped tsc 0 (incl. award-rates route) · vitest src/lib/staff 19/19 · surcharge-compliance
  test (references the award-rates path) 10/10 · canon rail pass · eslint clean · build NOT run.
- **NOT done:** per-person classification level (no column — would be DDL; PARK). Public-holiday list is
  the hard-coded 2025–2026 one: **2027 dates are absent from both copies**, so from 1 Jan 2027 no shift
  is typed public-holiday by roster.ts or this check. Recorded; adding dates is a money-adjacent table
  edit outside MB1.

## PHASE 4 — SICK-COVER RANKER (draft only)
- **files:** `src/lib/staff/roster-cover.ts` (new, pure `rankCover`), `src/lib/staff/roster-cover.test.ts` (6 tests),
  `roster-price-load.ts` (+ `loadCoverInputs`: `staff_leave` approved|pending overlapping the week; staff,
  skills, `staff_availability` and per-candidate rates read ONLY when leave lands on a draft shift),
  `roster-price-card.ts` (+ `cover`), `roster-price-card-view.ts` (+ cover section),
  `api/staff/roster/price/route.ts` (+4 lines).
- **rule:** hard filters — not the absent person, not on leave, not unavailable (whole day, or a
  partial window overlapping the shift; `day_of_week` JS convention or `specific_date`), no clash with
  their own draft shifts. Rank: skill for the shift's role (no role → neutral) → shift cost at their
  rate via `priceShift` (unknown last, never $0) → fewest hours this week. Top 3. The day's forecast
  sales ride along (unknown today — table empty).
- **knock-on:** nobody fits → an owner line saying prep and ordering for that date may need to come
  down, **unsized**. Card ends "Suggestions only. Aria has not contacted anyone."
- **PARKED — sized knock-on via `replenishment-agent.ts`:** `generateReplenishmentDrafts()` WRITES
  purchase-order drafts and takes no demand-scaling input; a "smaller milk order" needs a new parameter
  on a money-adjacent ordering path. Not built unattended. No prep-list engine was found to shrink.
- **PARKED — D3:** no cover offer, SMS, email or roster change is sent or made.
- **render check found a real bug:** "sick leave leave" (`leave_type = sick_leave`) — fixed before commit.
- **mutation:** (1) removed the availability filter → 2 of 6 red; (2) removed the skill-first comparator →
  2 of 6 red; both restored → green.
- **gates:** scoped tsc 0 · vitest src/lib/staff 25/25 · canon rail pass · eslint clean · build NOT run.

## PHASE 5 — OVERTIME-AVOIDED LEDGER HOOK
- **files:** `src/lib/staff/roster-price-ledger.ts` (new, pure row builder), `roster-price-ledger.test.ts` (4 tests),
  `src/app/api/staff/roster/price/ledger/route.ts` (new, owner-only POST), `RosterPriceCard.tsx`
  (`onPriced` now generic over the draft type and passes the exact draft it priced),
  `src/app/dashboard/staff/roster/page.tsx` (+20: baseline ref set when the card first prices a week;
  after a successful Save or Publish of a CHANGED draft, fire-and-forget POST; AI re-draft resets the
  baseline — it is not an owner edit).
- **row:** `aria_autopilot_actions`, inserted directly (audit row, status `executed`, `domain people`,
  `priority routine`, `kind/action_type roster_edit_after_price`, `created_by owner`,
  `triggered_by mb1_priced_roster`). `action_data.v20 = { before, after }` — cost (null when unknown),
  known cost, unknown-rate count, overtime hours, hours, shift count, labour %. **Both sides are
  re-priced on the server** from the shifts sent; client numbers are not trusted. NOT via
  `createDecision` (would push the owner and emit a false 'proposed' event — its own SCOPE note).
- **no savings figure:** no delta field, no `amount_cents`, no `estimated_impact`, no `$` in title or
  description (test-enforced). MB18 owns any "saved" number.
- **mutation:** (1) swapped before/after in the builder → 1 of 4 red; (2) removed the unchanged-draft
  early return → 1 of 4 red; restored → green.
- **live proof (rolled back):** the exact row the builder emits, inserted into production
  `aria_autopilot_actions` inside a DO block that then raised → insert accepted by every CHECK
  (`id 9e9b6444…`, status executed, before 33000, after 24000); `count(*) where kind =
  'roster_edit_after_price'` = 0 afterwards. No triggers exist on the table (checked).
- **NOT verified:** the page → route → insert path in a browser (no session in this worker).
- **gates:** scoped tsc 0 · vitest src/lib/staff 29/29 · canon rail pass · eslint clean · build NOT run.
