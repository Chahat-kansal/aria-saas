# RUN-FIX-ROUND-3A — wrong statements + Ask quality (phone audit, second pass)

Branch `fix-round-3a` off `main` @ `64ab422`. Worktree `/home/claude/wt/round3a`. **Not pushed** (coordinator merges).
Input: `/home/claude/reports/Phone audit second pass.md`. Slice: WRONG STATEMENTS + ASK QUALITY. Layout, crashes and
POS-on-phone belong to the other agent and were not touched.

Gates per phase: `tsc --noEmit` = 0 (NODE_OPTIONS=--max-old-space-size=6144) · full `vitest run` green · eslint on
changed files clean · `npm run eval:ask` ≥ floor (start of run: **34/34 pass^5**) · canon rail `--working-tree` pass.
`npm run build` skipped per the sprint instruction. Pre-push hook NOT run (nothing pushed).

---

## PHASE 1 — /dashboard/slow-day invents data (audit N2, critical)

**Root cause.** The page ran its own client-side copy of the slow-day maths with no threshold. With zero sales every
weekday averaged A$0; the stable sort put Sunday first and Saturday last → "Slowest day Sun / Busiest day Sat". A
`useEffect` then called `/api/aria/slow-day` on load *and* on every day tap; the route's prompt carried
`"estimated_uplift": "15-25% more revenue"` as its JSON example (the source of "+25–35%"), and the model was never told
the business had no loyalty programme (the source of "Double points"). `/dashboard/churn` used the canonical
`computeSlowDay()` and said "not enough data" — two copies, two answers (RULE 16 #4).

**Changes**
- NEW `src/lib/aria/slow-day-rank.ts` — pure `rankSlowDays()` + the ONE shared threshold
  (`SLOW_DAY_MIN_SALES`=10, `SLOW_DAY_MIN_CALENDAR_DAYS`=3, `SLOW_DAY_MIN_QUALIFYING_DOWS`=3, flat line → null) and the
  shared empty-state sentence `SLOW_DAY_NOT_ENOUGH_DATA`. Pure so client pages can import it.
- `src/lib/aria/slow-day.ts` — `computeSlowDay(business_id, tz?)` now delegates to `rankSlowDays`; buckets weekdays in
  the **venue timezone** (was UTC — a 9 am Melbourne sale was the previous UTC day) and reads **status='completed'**
  (was `neq('voided')`, RULE 6). Query error is now logged (was discarded); still returns null so its five callers,
  some inside `Promise.all`, are not broken. Re-exports keep every importer compiling unchanged.
- `src/app/api/aria/slow-day-analysis/route.ts` — passes `businesses.timezone`; uses the shared message; reads the biz
  error; `.single()` → `.maybeSingle()`; additive `overall_daily_avg` and `calendar_days` fields.
- `src/app/api/aria/slow-day/route.ts` — re-derives the slow day server-side and returns
  `{ideas:[], insufficient_data:true}` when there is none; hands the model the FACTS (loyalty running? SMS/email
  consented audience counts, product count, "no past promotion, so uplift is unknown" — RULE 19); prompt no longer asks
  for `estimated_uplift`; NEW `src/lib/aria/slow-day-offers.ts` `filterSlowDayIdeas()` drops any idea on an unreachable
  channel, any loyalty mechanic without a loyalty programme, and any text predicting a % uplift; returns a real
  `baseline` (slow-day avg vs overall daily avg). Uses suburb/city instead of only city.
- `src/app/dashboard/slow-day/page.tsx` — reads `/api/aria/slow-day-analysis` (the canonical computation churn uses);
  honest "No slow day to show yet" state with the shared sentence; **no AI on load or on day tap** — the owner taps
  "Draft promo ideas"; the "+uplift" line is gone, replaced by the real baseline sentence ("…how much a promotion would
  add is unknown until you have run one"); "Revenue gap" sub-label no longer says "potential uplift".
- `src/app/dashboard/churn/page.tsx` — uses the shared sentence (it said "30 days", which was never the real threshold);
  "Last 90 days average" → the real 28-day window; promo button disabled without data; two invented playbook figures
  removed ("est. saving ~$250", "Order 30% less perishables").
- `scripts/ai-cost-model.json` — `fixround3a_slow_day_promo_on_demand`: mid **$0.0005/biz/day** (high $0.004); total
  as-is AI $1.1982/biz/day. Net effect is a cost *reduction* (no call on load).

**Sweep.** `Slowest day|Busiest day|potential uplift` in tsx → 1 file (this page). `computeSlowDay(` callers → 5
(reels/ideas, daily-briefing, slow-day-analysis, social-suggest, radar/loss-detector) — all now get venue-day +
completed-only; only slow-day-analysis passes the venue tz, the rest get the date-au default (Melbourne), listed below.
`est. saving ~|30% less perishables` → 0 remaining.

**Mutation checks (all went red).** Removed flat-line guard → 1 red ("all-zero sales"). Bucketed by raw UTC instead of
venue → 1 red ("buckets by the venue day"). Removed loyalty filter → 1 red ("Double points").

**Canon rail.** Flagged (1) `supabase-error-not-read` on the analysis route's biz read → fixed; (2) `ad-hoc-revenue-sum`
on the grand-average sum that *moved* from slow-day.ts into slow-day-rank.ts. That sum is the registry-canonical
slow-day baseline over completed rows, not a revenue figure; rewritten as a for-loop with a comment naming the flag.
**Stated here so it is not mistaken for a silent dodge** — a reviewer may prefer an allowlist entry instead.

**NOT done.** The four other `computeSlowDay` callers do not pass `businesses.timezone` yet (Melbourne default — right
for VIC/NSW/TAS/ACT, an hour off for QLD in summer, wrong for WA/SA/NT). `computeSlowDay` still returns null on a DB
error rather than throwing (callers depend on it). The slow-day POST route still builds its own Anthropic client
(grandfathered; the gateway migration is its own backlog) and does not log to `aria_ai_calls`. Not exercised in a
browser — proven by unit tests + tsc; the page/route were not hit against a running build.

**Discovered.** `/api/aria/generate-promotion` (churn's "Create promo") was not audited for invented uplifts.

---

## PHASE 2 — new false all-clears + invented weather figures (audit N3, N5, N8)

**Changes**
- NEW `src/lib/aria/all-clear-verdict.ts` — pure `stockVerdict()`, `visaInsight()`, `weatherPlaceLabel()`.
- `src/components/dashboard/RetailDashboard.tsx` (N3) — tracks how many products Aria could see (`null` when the
  `/api/pos/products` read failed — its catch used to return `[]`, which also produced "healthy"). "All stock levels
  healthy ✓" only when products > 0 and none low; 0 products → "No products in Aria yet, so there is no stock to check.
  Add products"; failed read → "Couldn't check stock just now." Passes the venue's lat/lng/suburb/state/timezone to the
  weather card.
- `src/app/api/aria/page-insight/route.ts` (N5) — staff strip counts staff and staff with a visa date first. 0 staff →
  `no_data` (the AriaSays "No data yet" state). Nobody expiring → a deterministic sentence that says what Aria actually
  checked ("No recorded visa expiries in the next 30 days. 2 of 4 staff have no visa date recorded, so they aren't
  checked.") — **no model call, never "compliance is clear"**. The model is only asked when someone IS expiring. All
  three reads check `error`.
- Same route, slow-day strip — **a third copy of the slow-day maths** (server-local weekday = UTC on Vercel, `neq
  voided`, any 3 weekdays "qualified", ranked by 60-day *total*). Now reads `computeSlowDay()` with the venue tz, so the
  strip and the page cannot disagree; the prompt is handed "no past promotion is recorded, so uplift is unknown"
  (RULE 19). Sibling of Phase 1, found here.
- `src/components/dashboard/ProWidgets.tsx` (N8) — `WeatherWidget` takes the venue's coordinates/place/timezone.
  With coordinates: "Tomorrow's forecast — Fitzroy, VIC". Without (the audit business has none): "— Melbourne
  (default)" plus "Add your address in Settings for your own forecast →". The line is now just "63% chance of rain" —
  the hard-coded "expect 15% lower foot traffic" and "foot traffic should be normal" are gone.
- `src/app/api/weather/route.ts` — optional `tz` (IANA-validated) so "tomorrow" is the venue's tomorrow.
- `src/app/api/aria/daily-briefing/route.ts` — sibling: the 7-day forecast carried hard-coded "+30% / -15% / +10% foot
  traffic". Replaced with qualitative text; the leading +/- the briefing page colours on is kept.

**Sweep.** `stock levels healthy|All stock|compliance is clear|No visa expiry|lower foot traffic` → 3 hits:
RetailDashboard (fixed), ProWidgets (fixed), `src/app/dashboard/page.tsx:150` "All stock levels look healthy" —
**dead code**: every industry returns a dedicated dashboard component before that JSX, so not touched. `foot traffic`
with a number → 1 more (daily-briefing, fixed). `/api/weather` consumers → 2 (ProWidgets fixed; churn page's history
call still uses the Melbourne default — listed).

**Mutation checks (all red).** Removed the 0-products branch → 1 red. Removed the 0-staff branch → 1 red. Put the
"expect 15% lower foot traffic" line back → 1 red (source rail).

**Gates.** tsc 0 · vitest 463 files / 3974 tests green · eslint clean · eval:ask 34/34 · canon rail pass.

**NOT done.** Not rendered in a browser. The churn page's weather-vs-revenue history still fetches Melbourne coordinates.
The audit business has no address/lat/lng at all — the forecast it sees is still Melbourne's, now *labelled* as the
default rather than presented as the venue's.

---

## PHASE 3 — POS home header: raw user id, dateless time, "Open the register" while open (audit N4)

**Sale logic: looked at, not changed.** Nothing on the sale path (`create-sale`, terminal, `pos_sales` writes, session
POST/PATCH) was edited. Changes are display-only plus additive GET fields.

**Changes**
- NEW `src/lib/pos/session-header.ts` — `openedByLabel()` (owner → first name, else "you"/"the owner"; anyone else →
  "a team member"; **can never return the id**), `openedAtLabel()` (wraps the existing `formatVenueInstant` — venue
  clock, correct AEDT/AEST label, "yesterday at…" / "Thu 17 Dec at…"), `noSalesYetLine(biz, registerOpen)`.
- `src/app/api/pos/sessions/route.ts` GET — **additive** `opened_by_name`, `opened_at_label`, `timezone` beside the
  unchanged `openSession` (default and `?open=true` paths). Consumers: `/pos` home (updated) and the close page (ignores
  them). Owner read checks its error.
- `src/app/pos/page.tsx` — header now "Opened yesterday at 12:44 pm AEDT · by Chris"; device-clock fallback carries the
  date. KPI "Revenue today" → "Revenue this session" and "Best seller today / by volume" → "Best seller / busiest recent
  session": both figures come from the open session / closures, which the audit showed can be >24 h old, so "today" was
  false. The "Last 7 days" chart shows a sentence instead of an empty box when every day is A$0.
- `src/app/api/aria/pos-insight/route.ts` — the no-sales line reads whether a register is open: "The register is open
  and ready." vs the old "Open the register and start selling!".

**Sweep.** `opened_by` rendered in UI → 4 sites: `/pos` home (fixed); terminal header (already maps a UUID to "Owner" —
terminal is the other agent's domain and the sale page, not touched); **terminal cashier modal line 4474 "Current:
{opened_by}" can still print the UUID — listed for the POS-on-phone agent**; `/pos/sessions` (type only, not rendered).

**Mutation checks (all red).** `openedByLabel` returning the id → 1 red; `noSalesYetLine` ignoring register state →
1 red; putting `{session.opened_by}` back in the page → 1 red (source rail).

**Gates.** tsc 0 · vitest 464 files / 3983 green · eslint clean · eval:ask 34/34 · canon pass.

**NOT done.** Not rendered in a browser. The 7-day chart still keys days by UTC date (display only, listed).
`pos-insight`'s model call reads `content[0].text` while passing the `web_search` tool — when the model searches, the
first block is a tool block and the insight comes back empty (falls to the skeleton). Listed, not fixed (model-call
shape is MODEL-2 territory).

---

## PHASE 4 — Revenue Council "hasn't run today" at midday (audit N6)

**Proven, not inferred.** Production row (Sip, `agent_council_sessions`): `session_date = 2026-12-19`,
`created_at = 2026-12-19 20:00:09+00` = **7:00 am AEDT Sun 20 Dec**. The writer (`runCouncilSession`) stamps the UTC
date of the 20:00 UTC run; the readers matched `session_date` against the UTC date *now*. Equal until 11 am AEDT
(00:00 UTC); from then on the page said "hasn't run today yet" for the rest of the venue's day. `council-day.test.ts`
reproduces both halves with that exact row (works at 9 am, fails at 12:13 pm).

**A second, separate falsehood found.** The audit business (`324375ca…`) has **zero** council sessions ever. The
dispatcher (`api/cron/council-session`) only runs businesses with an `active`/`trialing` row in
`business_subscriptions`; the audit business has none (its trial lives on `businesses.subscription_status`). So "It
runs automatically every day at 7:00 am AEDT" was false for it regardless of timezone.

**Changes**
- NEW `src/lib/agents/council-day.ts` — `venueDayRange(tz, now)` (venue date + true UTC bounds via date-au) and
  `isVenueToday()`.
- `src/app/api/agents/council/route.ts` — finds today's session by `created_at` within the venue day (latest), reads the
  business timezone, checks errors. Additive `scheduled` (true/false/null) on the no-session response, from the same
  eligibility the dispatcher uses.
- `src/lib/aria/ask/business-context.ts` — Ask's council-narrative read had the identical bug (plan missing from Ask's
  context after 11 am); same fix, using the `tz` it already resolves (no new businesses query — TZ-RAIL-1 rail holds).
- `src/app/dashboard/agents/page.tsx` — when `scheduled === false`: "The council isn't scheduled for this business yet,
  so there's no plan to show today." Otherwise the existing line.
- **Writer deliberately untouched**: its UTC `session_date`, its `(business_id, session_date)` upsert and every
  existing row stay as they are. Re-keying the writer would create a second session on the switch-over day.

**Test rewritten (standing table, not deleted).** `src/lib/business-time-rail.test.ts` "THE DATE-COLUMN PAIR AT :366
IS DELIBERATELY LEFT ALONE" pinned the reader's UTC `todayStr`. Its concern — never change one half of the
session_date pair — is respected: the reader no longer reads `session_date` at all. The test now pins that arrangement
(writer's UTC stamp unchanged; reader block contains no `session_date` and uses `created_at` in the venue range), with
the reason written in the test.

**Sweep.** `from('agent_council_sessions')` readers keyed on a UTC "today" → 2 (both fixed); writer 1 (kept);
history route (orders by session_date, no "today" — fine).

**Mutation checks (red).** venueDate from the UTC clock → 1 red; route back to `.eq('session_date', utcToday)` → 1 red.

**Gates.** tsc 0 · vitest 465 files / 3991 green · eslint clean · eval:ask 34/34 · canon pass (after reading the biz
error — logged, not 500'd, because a multi-business owner makes that `.maybeSingle()` error and the old behaviour was
the empty response).

**PARKED — needs a decision (money):** whether trial businesses without a `business_subscriptions` row should get the
daily council (one multi-agent run per business per day). Not changed; the page now says it isn't scheduled.
**Discovered:** Sip's 2026-12-19 session is stuck at `status='running'` since 20:00 UTC (never completed) — not in this
slice, listed for whoever owns the council.
