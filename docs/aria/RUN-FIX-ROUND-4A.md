# RUN-FIX-ROUND-4A — TRUTH + ASK + DATA slice of the third phone audit

Branch `fix-round-4a` from `main` @ `6e40788`. Input: `Phone audit third pass.md` (20 Dec 2026).
Not pushed (coordinator merges). No DDL. Another agent owns UI/layout/business-type wording.

## SUMMARY

7 phases done, 0 parked whole (3 items parked inside phases). Commits: c33a271 · 23483b6 · 367c216 ·
0127969 · 4df4d29 · cc91c65 · f12ed65, then merge of main (894aeca, round-4b) → 5345eeb. Not pushed.
Final tree: tsc 0 · vitest 515 files / 4358 tests · eval:ask 45/45 (floor 39 → 45) · canon pass vs main
· eslint 0 errors. **`npm run build` could NOT be run here: SIGKILLed for memory twice (7 GB sandbox,
shared).** Run it before merging.

Three things to know:
1. The three majors are fixed at the cause: insight prompts now carry the account's age and the
   observed window (RULE 19), insight text is stripped of markdown at the source and at every
   renderer, and the "Council" card was the setup plan mislabelled — the daily council truly has
   never run for this business (0 subscriptions, 0 sessions); council spend is Ask answers.
2. Marketing's "2 active automations" was a hard-coded '2'. Truth is 0.
3. Nothing in Aria lets an owner set trading hours (only onboarding writes them). Ask no longer
   offers that step; the dashboard SetupGuide/Tour still do (UI slice — listed).

## AUDIT ROW → OUTCOME

| audit row | outcome | phase |
|---|---|---|
| T1 Marketing invented 60-day history | fixed (all 17 window contexts) | P1 |
| T2 raw markdown in Aria says + Ask link | fixed (source + 5 renderers + link) | P2 |
| T3 council contradiction | fixed (card labelled by real source; agents + AI usage explain) | P3 |
| T6 / N7 "How did I go this week?" = checklist | fixed (week first, one step) | P4 |
| 61 / 31 plan names disagree | fixed (planLabel everywhere except billing — parked) | P5 |
| 45 automations 2 vs 0 | fixed (one source) | P6 |
| 19 weekly target 0 vs blank | fixed | P7 |
| T12 shift reports A$0.00 | fixed ("—") | P7 |
| T11 inbox sentiment stable | fixed ("—") | P7 |
| N10 profit-leaks axis | fixed (one point/day) — stray "$0" element not located | P7 |
| T4 dashboard A$0k ×4 | fixed | P7 |
| N12 SEO "Run audit" | fixed (names real controls) | P7 |
| T5 trading-hours step | fixed in Ask/briefing; SetupGuide/Tour listed for UI slice | P7 |
| T8 smart reorder slow empty state | fixed (business-brain short-circuit) | P7 |
| 11 reorder US time | fixed (en-AU, venue tz) | P7 |
| AI-usage budget during Pro trial (US$10 Starter default) | PARKED — money/entitlement | P5 |
| Should a trial business be on the council dispatcher? | PARKED — billing/entitlement | P3 |
| billing page's own plan label | PARKED — money surface | P5 |

---

## PHASE 1 — observed window + account age in every page-insight prompt (T1)

**Live facts read first (read-only SQL, project nxfzippunqvqsvkmwtjv):** the audited business
`324375ca-…` "My Business" was created `2026-12-13 04:40 UTC`, timezone `Australia/Melbourne`,
`industry` null, `plan='starter'`, `subscription_status='trial'`, `weekly_revenue_target='0'`.
Audit at 20 Dec 03:01 UTC → account age 7 days in the venue calendar.

**Root cause.** The marketing branch built `Last 60d: 0 campaigns…` and nothing in the prompt said
the account had existed for 7 of those 60 days. `getBusinessContext` carries no lifecycle/age fact
(grep: 0 hits for `lifecycle|stage_fact|days_since` in get-business-context.ts / get-system-prompt.ts).

**Changes**
- NEW `src/lib/aria/insight-window.ts` — `accountAgeDays()` (venue calendar, null when unknown),
  `observedWindow(windowDays, ageDays)` = min(age, window) with an honest label, `accountAgeFact()`,
  `marketingEmptyVerdict()`.
- `src/app/api/aria/page-insight/route.ts`
  - ownership query also reads `created_at`; the system prompt gains `ACCOUNT AGE (fact)` and
    `LIFECYCLE (fact)` (from the existing `getBusinessLifecycle` — not a fourth helper). A failed
    lifecycle read is logged and the line omitted, never guessed.
  - every fixed-window context goes through `W(n)`: variance, profit-leaks, pos/terminal,
    cash-flow, orders, stocktake, suppliers, parcel-tracking, delivery, bookings, invoices, quotes,
    shift-reports, missed-demand, slow-day, marketing. Winback / loyalty / customers (60+-day
    lapse claims) say explicitly that on a younger account any such date can only be imported.
  - cash-flow divided 30-day revenue by a fixed 30; it now divides by the observed days (a 7-day
    account's A$/day was understated ~4×).
  - marketing reads the real customer count (`pos_customers`, `deleted_at is null`, error checked);
    0 campaigns AND 0 customers → deterministic plain statement, no model call, link to Customers.
- `scripts/ai-cost-model.json` — delta entry `fix_round_4a_page_insight_facts`.

**Sibling sweep.** `grep "Last \d+d|last 30 days|60d|30d"` in the route: 17 fixed-window contexts
found, 17 routed through `W()` or annotated (3 lapse claims). Other insight routes
(`booking-insights`, `customer-insight`, `first-insight`, `insights`, `inventory-insight`,
`pos-insight`, `product-insights`, `sale-insight`, `staff-visa-insight`, `supplier-insights`,
`widget-insights`) are separate routes, not "Aria says" page-insight contexts — listed, not changed.

**Mutation check.** (a) route restored to `main` → 3 of 12 tests red (hard-coded `Last 30d` found,
fact not wired, marketing not short-circuited). (b) `observedWindow` min() removed → 2 red.
Both restored → 12/12 green.

**Gates.** tsc 0 (first attempt OOM-killed, exit 137, while another worktree was building; retry 0) ·
vitest 495 files / 4154 tests green · eslint (changed files) 0 · canon rail pass ·
cost model: AI as-is $1.2003/biz/day (delta for this phase $0.0011–0.0042/biz/day, mid $0.0021).
`npm run build`: not run per phase (memory shared with other agents' builds) — run once on the final tree, see end.

**NOT done.** The other insight routes above. Live rendered output not exercised: no `.env.local`
in this sandbox, so the route was not called against the real model — proven by unit tests on the
pure helpers and pinned source checks only.

Commit: `c33a271`.

---

## PHASE 2 — no raw markdown on any insight card or in its Ask link (T2)

**Root cause.** `callClaude` in page-insight returned the model text verbatim; the Customers answer
came back as `**…**`. AriaSays printed it as text, and `insightAction()` copied it (asterisks and
`\n\n`) into the `?q=` of "Ask Aria what to do →".

**Changes** — strip at the source AND at every renderer (the card caches answers for an hour in
sessionStorage, so a pre-fix cached answer would otherwise still print raw):
- `page-insight/route.ts` — `callClaude` returns `stripMarkdownToPlainText(...)` (existing helper in
  `markdown-lite.ts`; no new helper).
- `AriaSays.tsx`, `AriaAwarenessBar.tsx`, `POSAriaInsight.tsx` (page-insight consumers),
  `SaleDetailDrawer.tsx` (sale-insight), `app/pos/dashboard/page.tsx` (pos-insight) — render through
  `stripMarkdownToPlainText`.
- `lib/ui/insight-link.ts` — the Ask question is one plain line.

**Sibling sweep.** JSX rendering an insight string raw: `grep "{(…)?insight}"` over components/app
→ 5 hits outside warehouse (parked) — all 5 fixed. `FirstInsightBanner` already used
`markdownToPlainLines` (0 change). `app/dashboard/warehouse/suppliers` — parked vertical, not touched.

**Mutation check.** Reverting each of insight-link.ts / AriaSays.tsx / route.ts to `main` turns 1 test
red each (3 of 3 mutations caught).

**Gates.** tsc 0 · vitest 496 / 4162 green · eslint changed 0 · canon pass.

**NOT done.** Not seen in a browser (no session in this sandbox). The phone check: open
/dashboard/customers and confirm the card and the Ask link have no `**`.

Commit: `23483b6`.

---

## PHASE 3 — the council tells one true story on three surfaces (T3)

**Truth, from the live DB (read-only):** business `324375ca-…` has **0** `business_subscriptions`
rows and **0** `agent_council_sessions` → the daily Revenue Council has never run; the agents page
("isn't scheduled") was TRUE. Its `aria_ai_calls` council rows (`council_synthesis` 10 calls /
23¢, growth/risk/context/strategy 9 each / 9¢) are `runAriaCouncil` answering Ask questions
(`request_summary` = "How did I go this week?", 19 Dec 21:02 UTC; "How is my business doing this
week…", 19 Dec 09:00). The dashboard card was `/api/aria/briefing`'s deterministic **setup plan**
(`setup_mode: true, council_mode: false`) under a hard-coded `Council · {mood}` header — the false one.

**Changes**
- NEW `src/lib/aria/briefing-source.ts` — `briefingSourceLabel()` from the route's own fields:
  setup_mode → "Setup plan", council_mode → "Council · mood", from_cache → "Daily brief", else "Aria".
- `AriaBriefingCard.tsx` — header uses it; date is the briefing's `generated_at` when the route sends it.
- `dashboard/agents/page.tsx` — the empty state now says it is the *daily council plan* that isn't
  scheduled, and that council spend in AI usage is the council answering Ask questions.
- `usage-breakdown.ts` — council_* keys labelled "Council answers · …", setup coach labelled.
  `api/dashboard/ai-usage/route.ts` — unmapped keys fall back to that shared table (it had its own
  drifting copy; RULE 16 #4) — so the AI usage page shows the same names.

**Sibling sweep.** Hard-coded "Council ·" labels in components/app: 1 hit (the card), fixed. Label
tables for agent keys: 2 (route + lib) — route now defers to lib for anything it doesn't map.

**Mutation check.** card → 1 red; usage-breakdown → 5 red; agents page → 1 red (3/3 caught).

**Gates.** tsc 0 · vitest 497 / 4172 · eslint 0 · canon pass.

**NOT done / discovered.** The skeleton line "Council is deliberating…" and the no-data copy "Not
enough data yet for a council briefing" still say council; they are loading/empty copy owned by the
UI-wording slice — listed for them. Whether this business SHOULD be on the council dispatcher (it is
on a Starter trial per `businesses.plan/subscription_status`, but has no `business_subscriptions`
row) is a billing/entitlement decision — not changed (PARK: money/authorisation).

Commit: `367c216`.

---

## PHASE 4 — "How did I go this week?" answers the week (T6 / brief item 4)

**Live:** `aria_ai_calls` 20 Dec 03:28:21 UTC, `council_setup_coach`, request "How did I go this
week?", response `next_steps: [all 7]` — identical to 03:27:42's "What should I set up first?".

**Changes** (`src/lib/aria/ask/strategies/answer-council.ts`)
- `SETUP_PERIOD_RE` / `setupPeriodAsked()` — this/last week, month, fortnight; "how has my week
  been"; "how's / how is / how was my week".
- `setupPeriodAnswer()` — line 1: `**This week:** $0 in takings — no completed sale has been
  recorded in Aria yet since your account opened 7 days ago. Setup: 0 of 7 steps done.` then ONE
  next step with its real page. The `$0` keeps the existing lifecycle receipt (`setupCoachProvenance`).
- The setup branch uses it for period questions; `learning_signal: 'setup_period_answer'`. Routing is
  unchanged: `SETUP_OVERVIEW_RE` still decides what reaches the lane ("How was my week?" only
  reaches it if the classifiers send it there — not widened, because for a TRADING business that
  would send the question to the five-model council).
- `council-latency.test.ts` — fixture gains `setup_steps` (the real lifecycle always has it) and the
  existing "How did I go this week?" test now also asserts the week-first answer.

**Eval.** 5 new tasks (`setup.*`, subject `setup_period`, incl. 1 control). Floor raised **39 → 44**;
`npm run eval:ask` = 44/44 pass^5.

**Mutation check.** `setupPeriodAnswer` made to return the old checklist → eval 40/44 (below floor,
red) and 3 unit tests red.

**Gates.** tsc 0 · vitest 498 / 4185 · eslint 0 · canon pass · eval 44/44.

**NOT done.** Register-open / float facts ("the register opened Sat 19 Dec with a A$200 float") are
not in the lifecycle read; adding a cash-session read to the hot Ask path was declined — the answer
states only what the lifecycle counted.

Commit: `0127969`.

---

## PHASE 5 — one plan label everywhere (row 61)

**Live:** `plan='starter'`, `subscription_status='trial'`, `trial_ends_at=2026-12-27`; no
`business_subscriptions` row. `getEffectivePlan()` (what the feature gates enforce) = **pro** during
the trial, so the sidebar's "Pro trial" was the true one; the others printed the raw column.

**Changes.** `planLabel()` added to the existing `lib/plans/plan-badge.ts` (no new module): active
trial → "Pro trial", else the effective plan capitalised. Used by the sidebar badge title (via
`planBadge`), Settings › Businesses, /profile (select gains the 4 trial/override columns — all exist),
/businesses (same), AI usage's plan line.

**Sibling sweep.** Raw plan renders in app/components: 6 hits — 4 owner surfaces fixed + sidebar;
`admin/costs` (admin table of the raw column — correct as is); `dashboard/billing` has its own local
`planLabel` beside "Free trial ends …" — billing/money surface, NOT changed (PARK, money).
`app/(dashboard)/settings/SettingsClient.tsx` reads `/api/user`'s plan — legacy `/settings` route,
listed, not changed.

**Mutation check.** trial branch removed from `planLabel` → 1 red; /profile reverted → 1 red.
**Test changed:** `plan-badge.test.ts` "paid pro" now expects `'Pro plan'` (was `'pro plan'`; the
sidebar renders it `capitalize`, so the pixels are unchanged) — reason written in the test.

**Gates.** tsc 0 · vitest 498 / 4192 · eslint 0 · canon pass.

**PARKED (money).** AI usage's *budget* during a Pro trial is the Starter default (US$10: no
`business_subscriptions` row → `PLAN_DEFAULTS.starter`). The label now says "Pro trial plan" above a
Starter-sized budget; which budget a trial should get is an entitlement decision for the founder.

Commit: `4df4d29`.

---

## PHASE 6 — one automation count (row 45)

**Truth.** Marketing's "Active automations 2" was a literal `'2'` in `marketing/page.tsx`. The only
automation store is `winback_automations` (live: the one table matching `%automation%`); the audited
business has 0 rows → 0 active. Winback's "0 active" was right.

**Changes.** NEW `src/lib/marketing/automation-count.ts` (`activeAutomationCount`, null = unknown).
Marketing fetches `/api/aria/winback-automations` and shows the count, "—" when unreadable. Winback
uses the same helper and shows "—" when its read failed (it showed 0). The route's read now checks its
error (RULE 7) and answers 503 instead of returning the four all-off DEFAULTS as if saved — consumers:
winback page + marketing page only (dashboard pages, not a cached PWA), both handle it.

**Sibling sweep.** `'Active automations'` / hard-coded stat values in marketing: 1 hit, fixed.
Automation counts elsewhere: winback tab label (fixed). 0 others.

**Mutation check.** marketing page reverted → 1 red.

**Gates.** tsc 0 · vitest 499 / 4196 · eslint 0 · canon pass.

Commit: `cc91c65`.

---

## PHASE 7 — data minors

NEW `src/lib/aria/fix-round-4a-data.ts` (pure helpers) + `fix-round-4a-data.test.ts` (18 tests).

| audit row | fix |
|---|---|
| 19 Weekly reports target "0" vs Settings blank | input shows blank + "Not set" when target ≤ 0 (Settings and the lifecycle already treat 0 as unset). Live: `weekly_revenue_target='0'`. |
| T12 Shift reports A$0.00 / A$0.00 with no data | `labourCardHasData()` — both tiles "—" when there are no timesheets, no sales, no staff rows. |
| T11 Inbox "sentiment: stable" with 0 interactions | route writes `'unknown'` when there is no data; page prints `sentimentLabel()` → "—" (also for 24 h-cached old "stable" no-data summaries). |
| N10 Profit-leaks axis "19 Dec ×3, 20 Dec" | `dailyLeakSeries()` — one point per venue day (latest run), venue time zone. Trend maths untouched. |
| T4 Dashboard 7-day y-axis "A$0k" ×4 | `revenueAxisTick()`; ticks hidden on an all-zero week (no scale to label). |
| N12 SEO "Tap 'Run audit'" with only "Preview & confirm" | the no-data text names both real controls in order (Run audit exists only once a site is connected — seo/page.tsx:134 vs :1375). |
| T5 Ask "Set your trading hours" → Settings with no hours field | Verified: **no owner surface writes `business_hours`** (only `api/onboarding/provision` inserts). `buildSetupSteps()` no longer offers the step (`TRADING_HOURS_EDITABLE = false`, flip when an editor ships). Setup checklists are now 6 steps. |
| T8 Smart reorder 15–30 s on "Analysing…/Checking connected business records…" | `/api/aria/business-brain` answers reorder/inventory with 0 products immediately (`missing_data: ['products']`, same shape as its timeout branch) — no model call. The reorder-forecast route already short-circuited after its item read. |
| 11 Reorder "Last updated" US format / UTC | `en-AU`, venue time zone. |

**Tests changed to the new behaviour (reason written in each):** `business-lifecycle.test.ts`,
`briefing-recs.test.ts` (7 → 6 steps), `setup-period.test.ts` (0 of 6). Eval: +1 task
`setup.no-trading-hours-step`, floor **44 → 45**, 45/45 pass^5.

**Mutation check.** business-brain route, AriaSays, business-lifecycle, inbox summary route → 1 red
each. **profit-leaks page → 0 red: the mutation check failed to fail** (only the pure helper was
tested). Wiring pins added for profit-leaks, shift-reports and inbox page; re-run → 1 red each.

**Sibling sweep.** Hours: `SetupGuide.tsx`, `SetupGuideCard.tsx`, `TourSpotlight.tsx` still offer
"Confirm/Set your trading hours" → `/dashboard/settings?guide=set_hours` (the tour spotlights the
"Save changes" button). Same false step, **UI components outside this slice — listed for the
UI agent, not changed.** Axis formatters `Math.round(v/1000)+'k'`: 1 hit (fixed).

**Gates.** tsc 0 · vitest 500 / 4214 · eslint 0 errors (1 warning in profit-leaks/page.tsx:105 is
pre-existing — same count on `main`) · canon pass · eval 45/45.

**NOT done.** Profit-leaks "stray $0 element at the end of the page" — not located with confidence; left.


Commit: `f12ed65`. Merge of main (round-4b, 894aeca) → `5345eeb`: auto-merged, only overlap
`src/app/profile/page.tsx` (planLabel intact). Gates re-run on the merged tree (see summary).
