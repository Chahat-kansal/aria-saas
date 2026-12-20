# RUN-FIX-ROSTER-TZ — roster cost preview on the venue clock

Branch `fix-roster-tz` (worktree `/home/claude/wt/rostertz`), from `main` @ `469e764`. Autonomous (RULE 20).
Not pushed (instruction: NEVER push). No DDL. `npm run build` skipped by instruction.

## SUMMARY

**4 phases done, 1 item parked, 5 commits on `fix-roster-tz` (not pushed, by instruction).**

| phase | what | result |
|---|---|---|
| P1 | roster costing on the venue's clock (URGENT money) | casual 7am–3pm Sunday Melbourne **$334.62 → $360.36** |
| P2 | revenue helpers page past 1,000 sales (money, added mid-run) | Sip has 1,802 completed sales; old code saw ≤1,000 |
| P3 | council "today"/"this Monday" on the venue clock | Perth "today" was 3 h early |
| P4 | planner date + promo default start on the venue date | was "yesterday" before 11 am Melbourne |
| P5 | bench | facts.staff_award.075 un-parked; eval **301/321**, floor 300 → **301** |
| parked | lane-day-counts state holidays | no observable effect today (see PARKED) |

**The three things to know**
1. **The roster cost preview was understating wages** for any shift whose UTC date differs from the
   venue's (every Saturday/Sunday morning, every public-holiday morning in AU). Fixed forward; saved rosters
   re-cost on their next save. Payroll was already right. The publish email/SMS to staff still prints UTC
   shift times (`publish/route.ts:34,108`) — **parked: message wording**, one-call fix noted in P1.
2. **Every revenue figure over a window with >1,000 sales was undercounted** through the canonical helper.
   Fixed with keyset paging. The snapshot's "≥1,000 rows ⇒ unknown" guard was kept as instructed but is now
   over-cautious (P2). 193 other files read `pos_sales` without paging — they should move to the helper.
3. **No SQL aggregate exists**, and `flash-revenue-agent.ts` calls an rpc `sum_revenue` that does not exist
   (silently falls back). DDL is not ours — if you want a server-side sum, that is a migration to approve.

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

---

## P2 — revenue-snapshot pages through the window (money, added mid-run by the coordinator; found by BRAIN-1+3)

**The bug.** `getRevenueSnapshot` / `getRevenueForRange` summed ONE PostgREST request. Supabase returns at
most 1,000 rows per request with no error, so any window with more than 1,000 completed sales was
silently undercounted for every caller. **Live evidence (SQL, 20 Dec 2026):** Sip Café holds **1,802**
completed sales, **$34,248.87**; the old code could see at most 1,000 of them for an all-time window.
(A run of the helper itself against production was not possible here — no service-role env in this
sandbox. The proof is the fake below, which caps at 1,000 like PostgREST.)

**Aggregate check first (as asked):** `pg_proc` in production has no public function matching
revenue / sales_sum / sum_sales. Found on the way: `flash-revenue-agent.ts:214` calls
`supabaseAdmin.rpc('sum_revenue')` — **that function does not exist**; the call errors inside a try,
`data` is null, and it falls back to an un-paged 2-hour sum (harmless at 2 h). Listed, not changed.

**Change** — `src/lib/aria/revenue-snapshot.ts`: one private `sumCompletedSales()` used by both helpers.
**Keyset paging** (`order('id')`, resume `id > last`), not `.range()` offsets — a sale written mid-read
cannot shift an offset page and be double-counted or skipped (decision logged under "two plausible
implementations": same result, safer under concurrent writes). Every page's `error` is read and thrown
(RULE 7). A 500-page ceiling (500,000 sales) **throws**, never returns a partial sum. Same filters
(`status='completed'`, venue-zone boundaries), same return shape, provenance unchanged.

**The snapshot's "hit the cap ⇒ unknown" guard** (`business-snapshot.ts:260`, `transaction_count >= ROW_CAP`)
is **kept, unchanged**, as instructed. Note for the founder: it is now over-cautious — with paging the
count is exact, so a venue with ≥1,000 sales in a window (e.g. 28 days) gets "unknown" for a figure that is
now correct. Relaxing it is a separate decision (it changes what the owner is told).

**Tests** — `src/lib/aria/revenue-snapshot-paging.test.ts` (5; TZ=UTC and Australia/Perth, plus
fix-round-6-venue-tz 28 still green): 2,345 sales across two days (+ voided and other-business rows
that must stay excluded) → 2,345 / exact sum in 3 requests; a 1,500-sale day; exactly 1,000; a failed
page 2 throws; under 1,000 = one request, unchanged.
**Mutation** — first page only (the original bug) → 4 red · no keyset resume → 3 red · page error
ignored → 1 red.

**Sweep** — `from('pos_sales')` reads outside tests: 367 call sites in 193 files without any `.range()`.
**Not swept** (declared domain is the canonical helper; the rest belong to their owners). The canonical
helper is what RULE 6 tells every revenue caller to use — migrating callers to it is the real fix.

---

## P3 — the council's "today" and "this Monday" on the venue clock (RUN-BRAIN-2B listed)

**Changes**
- `src/lib/aria/ask/strategies/answer-council.ts` — the ground-truth anchors' `gtTodayStart` and
  `gtThisMon` (and the last-week / same-week-last-month windows built from it) use the venue zone from
  `resolveBusinessTimezone(bid)` (cached; Melbourne only as its fallback). They were Melbourne's for every
  business: a Perth venue's "today" started 3 h early (2026-12-19T13:00Z instead of 16:00Z).
- `src/lib/aria/answer-council.ts` — the context brain's `weekStart` is the venue's Monday; resolved as a
  promise alongside the bizInfo read, so no new serial await before the advisors (ASK-LATENCY-1's
  "context reads start before the cache check" test still green).

**Tests** — `council-anchors.test.ts` (+1, drives the real `councilStrategy`): a Perth venue at Sun
20 Dec 10:00 AWST asks pos_sales from 2026-12-19T16:00Z (today) and 2026-12-13T16:00Z (Monday), never
Melbourne's 13:00Z. `answer-council.latency.test.ts` (+1, drives the real `runAriaCouncil`): the context
brain is handed 2026-12-13T16:00Z. Both files green under TZ=UTC and TZ=Australia/Perth.
**Mutation** — strategies change reverted → 1 red; lib change reverted → 1 red.

**Sweep** — zone-less `todayAEST()` / `startOfWeekAEST()` left in the two council files: **0**. Repo-wide
outside tests: **45** — other domains, listed not changed.

**NOT done** — `context-brain.ts:56` prints `Week starting: ${weekStart.toDateString()}` — `toDateString()`
is the SERVER's zone, so on Vercel (UTC) a Melbourne/Perth Monday-midnight instant prints as **Sunday**.
That is prompt wording sent to Gemini (changes what the model is told) — listed for the brain sprints.

---

## P4 — the planner's "today" and a promotion's default start date are the venue's (RUN-BRAIN-2B listed)

**The bug.** `action-planner.ts` told the planner `Today's date: <UTC date>` and `promotion-writer.ts`
defaulted `starts_at` to the UTC date. Before 11 am in Melbourne (before 8 am in Perth) both were
"yesterday": the planner resolved "from today" / "next Tuesday" a day early, and a promo with no explicit
start began the day before.

**Changes** — `action-planner.ts`: `todayAEST(await resolveBusinessTimezone(businessId))`.
`promotion-writer.ts`: optional `today` on `BuildPromoParams` (omitted = old UTC behaviour).
`action-executor.ts`: both `buildPromotionRow` sites (create_promotion, apply_category_discount) pass the
venue's date. RUN-BRAIN-2B had parked this as "touches what a staged promotion says"; the coordinator's
sprint brief asked for it explicitly, and the change is a date fact (the owner's calendar day), not wording.

**Tests** — `action-planner-today.test.ts` (real `planAction`, gateway mocked: the prompt says
2026-12-21 at 07:00 AEDT Mon, never 2026-12-20) · `promotion-writer-today.test.ts` · `action-targets.test.ts`
+1 (real `executeAction` create_promotion: the inserted row's `starts_at` is 2026-12-21). TZ=UTC and Perth.
**Mutation** — planner UTC date → 1 red · writer ignores `today` → 2 red · executor passes none → 1 red.
The apply_category_discount site has no dedicated test (same one-line change as the tested site).

**Sweep** — `new Date().toISOString().slice(0, 10)` left in `src/lib/aria/ask/` outside tests: **1** — the writer's own documented fallback when no `today` is passed (every in-repo caller now passes it).

---

## P5 — bench: un-park the roster-costing acceptance task, raise the floor

- `ask.eval.ts` compute `award`: `awardContextFor(industry, state, tz)` — the context carries the zone as
  roster costing now builds it. `bench-tasks.ts`: `facts.staff_award.075` removed from `BRAIN_ACCEPTANCE`
  (owner FOUNDER, "URGENT money") — it passes. (Its description still states the old bug; ids/descriptions
  left untouched so earlier ids stay stable.)
- **Eval: 300/321 → 301/321 pass^5. Floor 300 → 301.** By lane: facts 69/71 → 70/71.
- **Mutation** — penaltyFor reverted to the UTC slice → eval 300/321, **exit 1** (below floor 301).

---

## PARKED — lane-day-counts.ts uses Victoria's holidays (listed by RUN-BRAIN-2B)

Built, tested and **reverted**: the mutation check **failed to fail**, and on inspection there is no
behaviour to fix. `reconcileDayCounts()` only recognises Christmas / Boxing Day / New Year names
(`day-count-check.ts` ALIASES), and the minimum `days_until` for each of those names is **identical in all
8 states** (measured with `venueClock` for 20 Dec 2026/2027/2028 — state-only names like SA's
"Proclamation Day" and TAS's second "Boxing Day" never win the per-name minimum). Passing the state would
add a businesses read on 5 lanes for zero observable change, and a test of it would be unfalsifiable
(standing table: PARK). **It becomes a real bug the day the alias list grows** (e.g. "Labour Day": WA
1 Mar 2027 vs VIC 8 Mar) — whoever adds an alias must pass the business's state in the same change.
