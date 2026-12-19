# RUN-FIX-HONESTY-1 — wrong statements and false states (phone audit slice)

## SUMMARY (read this if nothing else)

**9 phases done, 0 halted.** Commits P1–P9 + this log commit on branch `fix-honesty-1` (base `00d978a`). Not pushed.
Merges cleanly onto current `main` (checked with `git merge-tree` after `fix-safety-1` landed).

The three things to know:
1. **Two features could never have told the truth, whatever the data.** BAS used a hard-coded `FY = 2026`, so since 1 July
   every draft — page, cron and compliance route — was built for Apr–Jun 2026 (fixed, P1). Stock **variance** is computed as
   `current + sold − recv + recv − sold − current = 0` for every item, so the page could only ever say "your stock is accurate"
   (copy made honest, P7; **the calculation itself is PARKED** — it needs a counted baseline).
2. **The founder's test business has `industry = NULL`**, which routed it to the Tradie dashboard (pipeline, bookings, quotes).
   A missing industry now gets the retail dashboard (P6). Worth setting the column on that account too (not done: data write).
3. **The whole-repo `tsc` never completed here** (OOM on the shared box, five tries). Phases were gated by a scoped typecheck
   of every changed file and its importers (0 errors, mutation-proven) plus the full vitest suite (green). **Run the full
   `npx tsc --noEmit` and `npm run build` on the merged tree before pushing.**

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


## Audit row → outcome (every WRONG STATEMENT / FALSE STATE row; other rows named with their owner)

| Audit row | Outcome | Phase |
|---|---|---|
| BAS "Current Quarter" = Q4 FY2026 in December | FIXED (root cause: hard-coded FY) | P1 |
| BAS accountant summary raw markdown | FIXED | P1 |
| BAS ~15 s "Loading BAS data…" | other agent (loader) | — |
| Cash flow "healthy" with $0 | FIXED | P2 |
| Cash flow "estimated expenses (68%)" on no data | FIXED — no verdict without sales; 68% kept only as a labelled method when there are sales | P2 |
| Cash flow raw `#` commentary | FIXED (and no LLM call on no data) | P2 |
| Cash flow "+A$0 projected", "December typically spikes" | FIXED ("—"; seasonal line hidden with no history) | P2 |
| Finance "LOW RISK" on all-$0 | FIXED | P3 |
| Finance AI/external $0.00 vs AI usage A$0.58 | FIXED (line was never writable; now "not tracked", links AI usage) | P3 |
| Finance P&L range ends on UTC date | FIXED (page + API, venue zone) | P3 |
| Finance footer internals (table names) | FIXED | P3 |
| Finance single $0 "pending" recon row | NOT CHANGED — `pending` is the stored truth | — |
| Ask Aria "One thing stood out… Connected" | FIXED for setup stage | P4 |
| Ask Aria light theme | other agent (layout) | — |
| "Aria says" never finishes | FIXED (final state) | P5 |
| Two LLM insights per view / duplicate advice | FIXED (one request; strip stands down) | P5 |
| "Take action →" to the same page | FIXED in AriaSays + strip (overlap with dead-link slice) | P5 |
| Parcel "Ask more" → topic=delivery | other agent (dead links) | — |
| Dashboard: retail shop gets service widgets | FIXED (null industry → retail) | P6 |
| Dashboard: Business health "A" vs "data needed" | FIXED | P6 |
| Dashboard: "Revenue this month $0 — from connected records" | FIXED by routing (that card is on the Tradie dashboard only) | P6 |
| Dashboard: two disagreeing greetings, "watching overnight", "there" | FIXED (server venue time, no claim, no "there") | P6 |
| Variance "🎉 stock levels are accurate" | FIXED copy; **calculation always 0 — PARKED (URGENT)** | P7 |
| Reorder "All items have sufficient stock" with 0 products | FIXED | P7 |
| Reorder chip overflow, US date format | other agent (layout / browser-clock) | — |
| Profit leaks 🎉 + "identified these areas" with no data | FIXED | P7 |
| Profit leaks 10 s skeleton | other agent (loader) | — |
| Intelligence "✓ All clear", "0% — 0 of 0" | FIXED | P7 |
| Churn "Great retention! 🎉" with 0 customers; "Customers tracked" mislabel | FIXED | P7 |
| Winback "All customers visited within 60 days" with 0 | FIXED | P7 |
| Settings placeholders look like saved data | FIXED (+2 POS siblings) | P8 |
| Audit log "Required by MARA Code of Conduct" | FIXED | P8 |
| Scheduled reports raw cron + wrong "10 PM AEST" | FIXED (venue zone, DST, pinned to dispatcher) | P8 |
| Scheduled reports list stuck "Loading…" | other agent (loader) | — |
| AI usage A$ on USD figures | already FIXED on main by FIX-SAFETY-1 P5; duplicate dropped | — |
| AI usage 25 s load, empty chart | other agent (loader/layout) | — |
| Reviews "Response rate 0%" with 0 reviews | FIXED ("—") | P9 |
| Staff "Labour ratio 0.0%" with $0 revenue | FIXED ("—") | P9 |
| Staff free-text clock-in name, ISO dates | PARKED — clock-in identity is authorisation; dates are format | — |
| Dynamic pricing "Annual gain A$0" | FIXED ("—" with no suggestions) | P9 |
| In-store "Missed demand A$0" | FIXED ("—" with no conversations) | P9 |
| In-store kiosk URL exposes UUID / differs from /share | PARKED — URL/identity change, not wording | — |
| Inventory "Inventory value A$0" beside "can't value" | FIXED ("—" with no products) | P9 |
| Competitors "Aria will start monitoring tomorrow" | FIXED | P9 |
| Marketer "Grounded in your real stock" with 0 products | FIXED | P9 |
| Shift reports "this week" vs "last 7 days" | FIXED | P9 |
| Shift reports "No shift reports" vs dashboard "Register opened" | PARKED — two data sources disagree; needs a decision on which is the shift record | — |
| Share: daily QR vs "print by the till" | FIXED (reprint every 5 days stated) | P9 |
| Community "engagement 0%" | NOT FIXED — figure is computed in a shared analytics component this run did not trace; listed | — |
| Marketing "Active automations 2" vs 0 SMS sent | PARKED — automations can be active with 0 sends; needs the automation table read before calling it wrong | — |
| Orders / parcel-tracking insight text wrong ("connect supplier orders in Settings", parcels vs food delivery) | PARKED — model output from page-insight; fix belongs in that prompt's facts (RULE 19), not wording here | — |
| Sidebar "All features unlocked" beside "Trial ends" / settings/businesses | PARKED — plan/entitlement statement (money); needs a decision on what a trial includes | — |
| Online ordering "Share your menu link" with no link; "menu" for retail | PARKED — missing feature surface, not a wording fix | — |
| Reels "Reading your sales data…" with no data, PLUS badge on starter | other agent owns /reels (layout) — listed for them | — |
| Profile passkeys "coming soon" stub | PARKED — RULE 9 feature gap, not a wrong statement | — |
| Profile/devices "Nothing to show yet" flash; bundles "(0)" before load | other agent (loader) | — |
| SEO "yourcafe.com.au", custom-features café examples, invoices "services" tab | NOT FIXED — vertical-specific example copy; low risk, listed | — |
| Weekly reports target "0" vs Settings blank | NOT FIXED — needs the column read to know which is right | — |
| Every phone-layout / overflow / dead-link / POS-nav / floating-button row | other agent (phone-layout slice) | — |

## PARKED — needs a human
1. **URGENT — `calculateVariance()` is a tautology** (`src/lib/business-data.ts:275`): variance is 0 for every item regardless
   of data. Needs a counted baseline (last stocktake) to compare against — a design decision.
2. `bas_drafts` upsert error unchecked in `generateBasDraft` (RULE 7, tax path).
3. `/api/aria/cash-commentary` does not verify the caller owns `business_id` (authorisation → safety slice).
4. Founder test business `My Business` has `industry = NULL` — setting it is a data write, not done.
5. `api/compliance/bas` `getPriorQuarter` / `getAuTaxCalendar` use the server clock (boundary-hours only).
6. Old BAS drafts labelled Q4 FY2026 generated after 1 Jul 2026 contain whatever that query returned; not touched (forward-only).

## Commits

| phase | sha |
|---|---|
| P1: BAS "current quarter" from the venue calendar; plain-text accountant summary | `d71fd51` |
| P2: cash flow says "not enough data" instead of "healthy" on zero sales; venue-dated forecast days | `50884cd` |
| P3: finance — no LOW RISK on all-zero forecast, venue-date P&L range, honest external-cost line | `d3bd448` |
| P4: Ask Aria welcome stops claiming "Connected" / "One thing stood out" in the setup stage | `54a8b83` |
| P5: "Aria says" always reaches a final state; one insight request per page view; no self-links | `091e5c4` |
| P6: dashboard — null industry gets the retail dashboard, no "A" health with no data, venue-time greetings | `461ba66` |
| P7: variance, reorder, profit leaks, intelligence, churn, winback say "not enough data", not 🎉 | `b487a36` |
| P8: settings — example placeholders look like examples, audit log drops MARA, report schedule in venue time | `e9d5df3` |
| P9: — instead of invented zeros; no monitoring promise nothing keeps; honest copy on marketer, shift reports, share | `b636940` |
| run log summary + audit table | this commit |
