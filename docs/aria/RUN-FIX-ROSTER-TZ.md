# RUN-FIX-ROSTER-TZ — roster cost preview on the venue clock

Branch `fix-roster-tz` (worktree `/home/claude/wt/rostertz`), from `main` @ `469e764`. Autonomous (RULE 20).
Not pushed (instruction: NEVER push). No DDL. `npm run build` skipped by instruction.

## SUMMARY

_(written at the end of the run — see the bottom of this section)_

---

## P1 — roster costing reads the venue's wall clock (URGENT money, from RUN-BRAIN-2B)

**The bug.** `staff_shifts.start_time` is `timestamptz`. The roster path read each instant on the UTC
clock: `hydrateShiftCosts` (save / AI draft) and `priceShift` (cost preview, sick cover) called the
verified award engine `priceShiftPay` without `timezone`; `penaltyFor()` labelled the day from
`startIso.slice(0, 10)`; the preview's `date` / `start_hhmm` / `end_hhmm` were `.slice()`s of the UTC
string. A casual 7 am–3 pm **Sunday** Melbourne shift (`2026-12-19T20:00Z`) was costed as **Saturday**.

**Before / after (cafe, VIC, casual, the BRAIN-2B example, measured by `roster-tz.test.ts`):**
before **$334.62** (Saturday) → after **$360.36** (Sunday). The preview understated that shift by $25.74.

**Changes**
- `src/lib/staff/roster.ts` — `AwardContext.timezone?` (optional; omitted = the timestamp's own clock,
  the contract payroll's `applyPenaltyRates` already has). `awardContextFor(industry, state, timezone?)`.
  New `shiftWallClock(iso, ctx)` = `award-pay.ts` `localWallClock` (no new conversion code).
  `penaltyFor` reads the venue day. `loadAwardContext` reads the zone via the canonical cached
  `resolveBusinessTimezone` (Melbourne = its documented fallback), in parallel with the existing read.
  `hydrateShiftCosts` passes the zone to `priceShiftPay` and picks the rate on file at venue time.
  `summariseRoster(shifts, ctx?)` buckets `by_day` and labels conflicts on the venue clock
  (`WageSummary` keys `by_day` by the venue's week dates — a Sunday-morning shift's cost sat under Saturday).
- `src/lib/staff/roster-price.ts` — `priceShift` passes `ctx.timezone` to `priceShiftPay`; `date` /
  `start_hhmm` / `end_hhmm` are the venue wall clock.
- `src/lib/staff/roster-price-load.ts` — `loadRosterPriceInputs` builds `ctx` with the zone; forecast
  dates (venue dates) and rate lookups use the venue clock. `loadCoverInputs` matches leave on the venue date.
- `src/lib/staff/roster-cover.ts` — `rankCover`'s date/leave/availability/displayed times on the venue clock.
- `src/lib/staff/pay-rates.ts` — `resolveHourlyRateCents(..., timezone?)`: given, the effective date and
  weekday/weekend day are the venue's (it used `toISOString()` date + server-local `getDay()`). Omitted = unchanged.
- `src/app/api/staff/roster/route.ts`, `.../publish/route.ts` — pass the venue zone to `summariseRoster`
  (response shape unchanged; only which date key a shift's cost sits under).

**Never below the award.** Unchanged — the cost is still `priceShiftPay`'s; existing invariant tests
(award-pay.test.ts property oracle, roster-price, roster-cover, roster-underpay) all green. New test:
a zoned Sunday shift at a too-low rate costs exactly the casual Sunday floor.

**Tests** — `src/lib/staff/roster-tz.test.ts` (14), run under `TZ=UTC` and `TZ=Australia/Perth`, both 14/14:
Melbourne Sunday example; zoned == wall-clock (payroll's engine); Perth Sunday/Monday; award floor;
naive strings unchanged; priceRoster day + forecast alignment; penaltyFor; rankCover; summariseRoster;
rate-on-file day (Melbourne Monday 07:00 = Sunday 20:00Z → weekday rate; Perth Sunday → weekend);
loadAwardContext, hydrateShiftCosts, loadRosterPriceInputs carry the zone.

**Mutation** (each reverted alone, `TZ=UTC`): drop tz in priceShift → 5 red · penaltyFor slice → 3 red ·
PricedShift.date slice → 3 red · rankCover date slice → 1 red · summariseRoster slice → 1 red ·
pay-rates tz branch off → 1 red · hydrateShiftCosts without tz → 1 red · loadAwardContext without tz → 2
red · loader ctx without tz → 1 red. **Finding recorded:** the first run of the hydrateShiftCosts
mutation **failed to fail** (no test reached the server loaders) — fixed by adding the three loader tests
with mocked `supabaseAdmin` + resolver; re-run went red.

**Sweep** — `priceShiftPay(` callers: 3 (roster.ts, roster-price.ts — fixed; payroll.ts — already passes
the zone). `priceShift(` callers: roster-price.ts, roster-cover.ts (2 calls) — all receive ctx with the
zone. `penaltyFor(` callers: roster-price.ts, ask.eval.ts (P5). `awardContextFor(` builders: 4 —
roster.ts (fixed), roster-price-load.ts (fixed), payroll.ts (unchanged: passes the zone to the engine
itself), ask.eval.ts (P5). `resolveHourlyRateCents(` callers: 5 — 3 roster (fixed); `timesheets.ts:79`
and `api/pos/timesheets/route.ts:119` use `new Date()` + `toTimeString()` (server-local "now") — **listed,
not changed** (clock-in path, not roster). `start_time.slice` on staff paths: listed below.

**NOT done, and why**
- `src/app/api/staff/roster/publish/route.ts:34` and `:108` — the shift times in the **email / SMS sent to
  staff** on publish are `start_time.slice(11, 16)` (UTC for a zoned instant). **PARKED** — message
  wording / staff contact (RULE 20). Fix is one call: `shiftWallClock(s.start_time, { timezone })`.
- `src/lib/staff/reports.ts:69,83`, `workforce-brain.ts:57` — day buckets from `.slice(0, 10)` of
  `start_time` / `clock_in`. Same class, outside the roster cost path — listed for a later sprint.
- Historical `pos_rosters.shifts[].cost_cents` are not recomputed (forward-only); a saved roster re-costs on its next save.

**Gates** — tsc 0 (first two attempts OOM-killed by another worktree's tsc; third, after it finished, 0) ·
vitest 554 files / 4865 tests green (TZ=UTC) · eslint (changed files) 0 · canon rail: see commit.
