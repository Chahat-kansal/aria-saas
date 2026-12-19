# RUN-FIX-HONESTY-1 — wrong statements and false states (phone audit slice)

Branch `fix-honesty-1` from `main` @ `00d978a`, worktree `/home/claude/wt/fix-honesty`. **Not pushed** (coordinator merges).
Input: `/home/claude/reports/Phone audit of every page.md` (66 rows). This run owns the WRONG STATEMENT / FALSE STATE items;
the phone-layout / dead-link / loader slice, payroll and safety belong to other agents.

## Gates used, and what they are worth (read this first)

- **tsc:** the whole-repo `npx tsc --noEmit` was **OOM-killed 5 times** on the shared 8 GB box (twice by the kernel while
  another agent's tsc ran, once at V8's own 4 GB heap limit, once at 5 GB). It never completed. In its place every phase was
  gated by a **scoped typecheck**: a temporary tsconfig extending the real one, listing every file changed on this branch plus
  the direct importers of changed lib modules (`compliance/bas`, `cron/bas-monitor`, both `BlockRenderer`s, `DashboardShell`,
  `agents/page`, `inventory-financing-agent`), with tsc following their full import graphs — 101 root files. **Exit 0, 0
  errors.** Its mutation check: one deliberate type error in `ax-welcome-copy.ts` → exit 2, error reported. It cannot see a
  file that is not reachable from those roots; the coordinator's merge must run the full tsc.
- **vitest:** full suite green — 417 files, 3,459 tests.
- **eslint** on every changed file: 0 errors; 7 warnings, all on lines this run did not touch.
- **canon-rail-guard:** run against the committed range at the end (see bottom).
- `npm run build` skipped on instruction. Pre-push hook did not run (nothing pushed). No DDL. No production writes.
- Commits were made at the end of the run, one per phase, explicit paths, after all gates passed on the final tree. Phases
  are file-disjoint, so each intermediate commit is a subset of a tree that passed; this is stated rather than claimed as
  per-commit gating.

## P1 — BAS "Current Quarter" + raw markdown
- **Root cause was bigger than the audit said.** `bas-agent.ts` had `const FY = 2026` hard-coded; from 1 Jul 2026 no quarter
  matched "now" and the fallback returned Q4 FY2026, so **every** BAS draft generated since July (by the page *and* by the
  `bas-monitor` cron and `compliance/bas`) targeted Apr–Jun 2026. Fixed: `quarterForYmd()` (pure) + `getCurrentQuarter(at, tz)`
  derived from the venue's local date (`businessToday`). Existing zero-arg callers unchanged.
- GET `/api/agents/bas/draft` adds `current_quarter` (additive; one consumer, the BAS page). The page shows a draft only if
  its `period_start` matches; otherwise "No BAS draft for Q2 FY2027 (… due …) yet" + "your most recent draft is under History".
- Accountant summary rendered through `markdownToPlainLines` (extended: drops `---`/`***` rule lines, strips `> `), `pre-line`.
- Tests: `bas-quarter.test.ts` (live bug date, every boundary, FY rollover, Melbourne/Perth UTC edge); markdown case added.
- Mutation: `fy = 2026` → 8 red; removed the rule filter → 1 red. Restored → green.
- Sweep: `FY = 20xx` / hard-coded years in src → 0 others. `getPriorQuarter`/`getAuTaxCalendar` in `api/compliance/bas`
  still use the server clock (`getMonth()`): correct except within hours of a boundary — listed, not changed.
- Not done: `bas_drafts` upsert's error is still unchecked (RULE 7) — behaviour change on a tax path, listed. Old Q4 FY2026
  drafts are not touched (forward-only).

## P2 — Cash flow "healthy" with no data, 68%, raw markdown
- `verdict.ts` (pure): no completed sales → `no_data` ("Not enough data yet…", links to `/pos/terminal` and integrations);
  the green "healthy" fall-through is now "on estimated costs (68% of revenue)… add your real costs to confirm" or "on the
  costs you entered…". The word *healthy* is gone. Card turns neutral grey with no data.
- No `cash-commentary` LLM call when there are no sales (cost down; it was producing generic advice). Commentary that does
  come back has its heading line dropped and markdown stripped.
- Forecast/projected net show "—" with no sales. Generic "December typically spikes revenue" hidden with no sales history.
- Real TZ bug fixed on the way: forecast days were keyed by `toISOString()` (UTC) + `getDay()` while actuals were AEST-keyed;
  now `todayAEST()` + `addDaysYmd()`.
- Mutation: removed the `salesCount === 0` branch → 1 red.
- Not done: `/api/aria/cash-commentary` does not check that the caller owns `business_id` (RULE 7) — authorisation, PARKED for
  the safety agent.

## P3 — Finance "LOW RISK" on $0, AI cost $0 vs usage, UTC date range, internals in footer
- `forecastHasData()`: an all-zero forecast row shows "Not enough data yet…" instead of the risk pill. `risk_level`'s CHECK
  has no `unknown`, so the agent keeps `low` and its **reason** now says "Not enough data: no completed sales, timesheets or
  expenses in the last 4 weeks" (also read by `/dashboard/agents`).
- P&L range: page default `todayAEST()`; API defaults and day bounds now `todayAEST/toAESTStart/toAESTEnd` with the business
  timezone (were UTC midnight — a 9am Melbourne sale fell on the previous day).
- "AI / external costs $0.00": `aria_external_costs` has **no writer anywhere in src** — the line could never be non-zero.
  Renamed "External service costs", shown "—" / "not tracked yet" when no rows (additive `external_costs_tracked`). Footer no
  longer prints table names; it links Settings › AI usage and says Aria's own usage is not part of the P&L.
- "No anomalies ✓" only when there were expenses to check.
- Mutation: `forecastHasData` → always true → 1 red.

## P4 — Ask Aria "One thing stood out… Connected to your till, stock and people"
- In the `setup` stage (server-computed lifecycle) the one "notice" is the next setup step, not a finding. New pure
  `welcomeCopy(stage, revenue)`: setup → pill "Not set up yet", headline "Let's get you set up.", tagline "Nothing is connected
  yet…". Early/trading stages unchanged.
- `honest-copy.test.ts` asserted the old strings in the surface file; rewritten (not deleted) to assert the surface routes
  through `welcomeCopy` and the strings live in the module; its mutation probe now mutates the module. Reason written in-file.
- Greeting was already venue-time (BQ3 P4); the audit's "Morning" at 05:30 Melbourne was correct.
- Mutation: setup branch disabled → 1 red. The light-theme switch is the layout agent's.

## P5 — "Aria says" never finishing, two LLM insights per view, duplicate advice
- `{insight:null, no_data:false}` had no final state ("Give me a moment, I'm thinking…" forever). `ariaSaysView()` makes it
  final: "Aria has nothing to add on this page right now." + Regenerate.
- The automatic second, fresh (paid) request for a null insight is **retired** (the instruction was one request per view);
  Regenerate still forces a fresh call. Recorded as a deliberate behaviour change, not a removal of a capability.
- `aria-says-registry.ts`: a mounted card claims its pathname; the shell's AwarenessBar waits 400 ms, stands down if claimed
  (no request, no render), and hides if a card claims later. One page view = one insight request where a card exists; the
  strip still serves pages without a card.
- "Take action →" / strip "→" hidden when the link is the page you are on (`isSelfLink`). **Overlap:** dead links are the
  other agent's slice — this touches only those two components.
- Sweep: page-insight callers = 3 (`AriaSays`, `AriaAwarenessBar`, `POSAriaInsight` — POS, outside the shell, unaffected).
- Mutation: `'nothing'`→`'loading'` and self-link → false → 2 red. Not exercised in a browser.

## P6 — Retail shop shown service widgets; Business health "A"; disagreeing greetings
- **Cause found live:** the founder account's business ("My Business", created 13 Dec) has `industry = NULL`;
  `business.industry ?? 'professional'` sent it to the **Tradie/Professional** dashboard (pipeline, bookings, quotes). Default
  is now `'retail'`, matching the existing "any other industry → RetailDashboard" fallback and Aria's verticals.
- Health: every check only subtracts from 100, so an empty business scored "A". `hasHealthInputs()`; with nothing to grade the
  route returns `grade:null, score:null, insufficient_data:true` (one consumer, the sidebar, already skips a null grade — a
  cached old bundle is safe). Sidebar shows "Business health · needs data".
- Greetings: five server copies of `now.getHours()` (UTC on Vercel) → `currentGreeting(business.timezone)`; RetailDashboard
  takes the server greeting as a prop (browser clock only as fallback). `AriaChat` could never say "evening" and claimed
  "I've been watching your business overnight" — now the same greeting, no surveillance claim. Missing owner name drops the
  clause instead of "there".
- RetailDashboard "🎉 Your business looks healthy today" / "All clear today ✓" → neutral "No recommendations…"/"Nothing urgent".
- Mutation: `hasHealthInputs` → always true → 1 red. The server pages are not rendered in a test (no session).

## P7 — "Healthy / all clear / 🎉" with no data
- **Variance — URGENT finding:** `calculateVariance()` (`lib/business-data.ts`) computes `opening = current + sold − recv`,
  then `theoretical = opening + recv − sold` = `current`, so **variance is always 0 for every item, whatever the data**. The page
  could only ever say "🎉 Your stock levels are accurate". Copy now says no variance can be shown without a stock count and links
  `/dashboard/stocktake`; API message no longer claims sales match stock. **The algorithm is NOT fixed** (it needs a counted
  baseline — design, not wording). PARKED, top of the list.
- Reorder: API returns the page's existing `no_data` branch when there are zero products; the empty list now says what it
  means ("no product matched the rules") instead of "All items have sufficient stock".
- Profit leaks: GET adds `completed_sales_30d` (additive, null = unknown); 0 → "Not enough data yet"; otherwise "No profit
  leaks found in your current data". Heading claims "identified these areas" only when there are leaks.
- Intelligence: "✓ All clear" → "No signals right now" + why; resolution rate "—" for 0 of 0.
- Churn: "Great retention! 🎉" removed; stat label "Customers tracked" was the count of customers away 30+ days → "Away 30+ days".
- Winback: "All customers visited within N days" → "No customer on file has been away…" + link.
- `ProWidgets` "✓ All clear" sibling. Sweep for 🎉/all clear/healthy: 6 more hits; 3 changed, 3 are event-based and true
  (holiday name, SEO "fixes applied", warehouse lots — parked vertical).
- Test: `false-all-clear.test.ts` source rail over 12 files (comments stripped). Mutation: reintroduced the winback string →
  1 red. Honest limit: these empty states are JSX; the rail proves the words are gone, not the rendered page.

## P8 — Settings placeholders, MARA, scheduled-report cron label
- Placeholders prefixed "e.g." and drawn faint/italic via a scoped `::placeholder` rule; Google's documentation Place ID
  replaced with "e.g. ChIJ… (copy it from Google)". Siblings in `/pos/settings` (ABN) and `/pos/outlets` (address) prefixed too.
- Audit log: "Required by MARA Code of Conduct" (migration agents) and "all data access" removed → "A record of changes and
  account activity in Aria…".
- Report schedule: the job really runs from dispatcher `h22` (22:00 UTC) gated `onUTCDay(0)`. New `describeUtcCron()` renders
  the NEXT run in the venue zone with the DST-correct label: "Sent Mondays at 9:00 am AEDT." (8:00 am AEST in winter, 6:00 am
  AWST in Perth). `WEEKLY_REPORT_UTC_CRON` is pinned by a test to the dispatcher entry. Unparseable shapes → null, not a guess.
- Mutation: dropped the weekday match → 2 red; reintroduced MARA → 1 red.
- Not done: the reports list stuck on "Loading…" is the loader slice.

## P9 — minor wrong statements
- "—" instead of a measured-looking 0: reviews response rate (0 reviews), staff labour ratio (no revenue; was green 0.0%),
  dynamic-pricing annual gain (no pending suggestions), in-store missed demand (no conversations), inventory value (no products).
- AI usage labelled A$ on US-cent figures (`aria_ai_calls.cost_usd_cents`; `aria_monthly_spend` is filled from it by trigger
  `trg_accumulate_spend`, read live): **already fixed on main by FIX-SAFETY-1 P5 (`ad4c0df`)** — this branch's duplicate edit
  was dropped before handover so the merge is clean. Overlap recorded.
- Competitor brief: "Aria will start monitoring tomorrow" → nothing is monitored until a scan or a competitor is added.
- Marketer: "Grounded in your real stock" → built from the products you have, add products for real posts.
- Shift reports: "Labour cost this week" beside "last 7 days" → "Labour cost, last N days".
- Share: the 5-day poster validity now says to reprint every 5 days (tokens.ts mints a 5-day token daily).
- Mutation: reverted the reviews guard → 1 red.

