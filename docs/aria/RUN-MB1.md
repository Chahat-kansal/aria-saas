# RUN-MB1 — PRICED-ROSTER

Source: `docs/aria/MATCH-AND-BEAT-PLAN.md` §4 MB1. Local commits only (coordinator pushes). Gates are
SCOPED (a tsconfig over touched files) because another worker shares the tree; `npm run build` was
not run by this worker (memory) — stated per phase. The pre-push hook did not run (no push).

## SUMMARY (top)

_Filled in at the end of the run._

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
