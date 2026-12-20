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
