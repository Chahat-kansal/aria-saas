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

