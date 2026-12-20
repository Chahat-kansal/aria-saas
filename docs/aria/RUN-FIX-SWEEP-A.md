# RUN — FIX-SWEEP-A (autonomous, RULE 20)

Branch `fix-sweep-a` (worktree `/home/claude/wt/sweep-a`, from `main` @ 8459a98). Not pushed (coordinator merges).
Gates per phase: tsc 0 · vitest green · eslint (changed files) 0 · `npm run eval:ask` ≥ floor · canon rail `--working-tree` pass.
`npm run build` skipped per sprint instruction. Baseline eval: 34/34.

## SUMMARY

**13 phases done, 0 parked as phases, 13 commits** on `fix-sweep-a` (not pushed — the coordinator merges). Items 1–11 from
the sprint plus the coordinator's four sweep-b additions (phases 12–13). Every phase: tsc 0 · vitest green (final 451 files /
3669 tests) · eslint 0 errors · eval:ask 34/34 (floor held all run) · canon rail pass · a mutation check that went red.
`npm run build` skipped per instruction. No DDL, no row writes, no deletes, no backfills; live DB used read-only.

**The three things the founder most needs to know**
1. **URGENT, found in phase 10, NOT fixed (parked):** three code paths select columns that do not exist on `businesses`
   (`latitude`/`longitude`/`state`; the real ones are `lat`/`lng`/`business_state`). The **daily-briefing route 404s for every
   owner**, the **labour-optimisation agent never produces anything**, and **first-insight always returns null**. One-line fixes
   each, but each brings a dead model-calling path back to life, so it needs a cost line and a yes. Also: **0 of 6 businesses
   have lat/lng**, so weather-based features cannot run until onboarding stores coordinates.
2. **Money-adjacent truth fixes:** the BAS draft save, account deletion, ad impressions and marketer post-all no longer report
   success when the database refused (post-all could have published the same post twice; deletion could leave a login alive).
   The spend-limit message said "resets at midnight AEST" — it actually resets at UTC midnight (11 am AEDT); it now says so.
3. **Dashboard numbers moved to the venue's day:** the 7-day chart, the pulse, the live ticker and the POS dashboard counted by
   UTC day (in summer every sale before 11 am landed on yesterday) and two counted drafts/open tabs as revenue. The POS
   dashboard's chart had drawn every bar as $0 (wrong key). All now come from one venue-day series via `/api/pos/reports`.

| phase | item | commit |
|---|---|---|
| 1 | cash-commentary ownership check | cfad765 |
| 2 | Ask honours `?topic=` (prefill, not send) | dd8f454 |
| 3 | day-count check on 5 more lanes | 9071a81 |
| 4 | planner null plan → next lane | 9949dc4 |
| 5 | propose-only in Works + executor | 4d43d44 |
| 6 | staged-action card in floating panel + POS Ask | 5d08374 |
| 7 | BAS save error + compliance venue clock | b6eb08f |
| 8 | RULE 7 × 5 routes | 19439da |
| 9 | 3 POS routes: ariaObserve → waitUntil | b976f58 |
| 10 | waste agent columns; outcome-learning RULE 6 | a5a13cb |
| 11 | computed zone labels; true spend-reset time | 15b6845 |
| 12 | dashboard chart/pulse/locations on venue days + rail | 75375a5 |
| 13 | RULE 7: supplier-reorder, marketer, highlights, ads, shift | aa39902 |

Not exercised in a browser or against a live model anywhere (no session in this environment); each phase says what its proof is.

---

## PHASE 1 — /api/aria/cash-commentary ownership check

**Premise verified** — route took `business_id` from the body and called Haiku with it; no ownership read at all.
`verifyBusinessOwnership()` exists in `src/lib/active-business.ts` but has **0 callers** and uses `.single()` with the
error discarded; the dominant pattern in `api/aria/*` (winback, actions, supplier-ai-suggestions…) is an inline
`businesses` read on `id` + `user_id` → 404. That pattern was used, with `.limit(1).maybeSingle()` and the error checked
(500 "Could not verify business" — never treated as owned).
**Changes** — `src/app/api/aria/cash-commentary/route.ts` (+7). New `route.test.ts` (4 tests: not-owned → 404 and no model
call; filters on id AND user_id; read error → 500, no model call; owner → 200).
**Consumer test** — only consumer is `dashboard/cash-flow/page.tsx` (sends its own business id); 404 for a foreign id is new
behaviour only for callers who were never entitled. Proceeds.
**Mutation** — removed the `!owned → 404` line → **1 red** (the 404 test).
**Sweep** — `api/aria/*/route.ts` that read `business_id` from the client with no recognisable ownership check: 5 flagged
(actions, staff-talk, business-chat, chat, business-brain) — **all 5 false positives** on inspection (actions has a local
`ownsBusiness`; staff-talk rejects a client business_id; the other three go through `collectBusinessData(id, { userId })`
and 404 on no business). 0 changed.
**Cost** — no LLM call added; a foreign-business call no longer reaches Haiku.
**Gates** — tsc 0 · vitest 438 files / 3583 tests green · eslint 0 · eval 34/34 · canon rail pass.

---

## PHASE 2 — Ask Aria honours `?topic=`

**Premise verified** — only producer of `?topic=` is `AriaSays` "Ask more" (26 page keys across the app);
`AskAriaTransition` (the default surface) read `q` and `c` only. Every "Ask more" landed on a blank composer.
**Decision (standing table: two implementations)** — `?q=` auto-sends because it is the owner's own words; `topic` is a
page label the product chose, so auto-sending would bill a model call for a question nobody asked. **Prefill, not send.**
Logged both; prefill is the revertible, no-cost one.
**Changes** — new `src/lib/aria/ask-topic.ts` (`topicPrompt()`: labels for all 26 keys, a readable fallback for unknown
keys, null for anything that is not a plain page key — a crafted URL cannot put arbitrary text in the composer).
`AskAriaTransition.tsx` (+19): one-shot effect declared after the draft-restore effect; skips when a thread URL (`?c=`) or
`?q=` is present, or when an unsent draft exists; otherwise `setInput(topicPrompt(topic))`.
**Verify** — `ask-topic.test.ts` (5): known key, unknown key, injection/oversize refused, every `<AriaSays page="…">` key in
`src/` yields a prompt, and the surface's topic block calls `topicPrompt` + `setInput` and never `ask(` (source-level, the
same style as `q-autosend.test.ts`; there is no render harness for this component).
**Mutation** — `setInput(prompt)` → `void prompt` → **1 red**.
**Sweep** — `?topic=` producers: 1 (AriaSays). Readers: now 1. `classic` page ignores topic too — not the default
surface, not changed.
**Not done** — not exercised in a browser (no session). The suggested question wording is new product copy; it is a
composer prefill the owner edits/sends, not a message sent to anyone.
**Gates** — tsc 0 · vitest 439 / 3588 green · eslint 0 · eval 34/34 · canon rail pass.

---

## PHASE 3 — day-count check on the five remaining lanes

**Premise verified** — `reconcileDayCounts` callers: response-validator (council Check 7), main (`guardMainAnswer`), the
eval graders. general / multi_domain / inventory_agent / action_planner / deliverable shipped model text unchecked.
ASK-QUALITY-2 listed them as "no venue clock in their context" — true, but the clock only needs the zone, and
`resolveBusinessTimezone()` (cached, Melbourne fallback) already resolves it from `bid`.
**Changes** — new `pipeline/lane-day-counts.ts` → `checkLaneDayCounts(lane, bid, text)` =
`resolveBusinessTimezone` → `venueClock(tz).upcoming_dates` → `reconcileDayCounts` (all three reused; nothing
re-implemented); logs corrections; a clock read failure leaves the text untouched (never fails the turn). Wired into each lane
**before `upsertConversation`**, so the corrected text is both shown and stored:
general (`generalResult.raw`), multi_domain (overview text), inventory_agent (`invResult.text`, both exits), action_planner
(preview text built from the model's `planned.title`), deliverable (response line built from the model's title).
**Verify** — `lane-day-counts.test.ts` (9): wrong count → 5 on 20 Dec (Melbourne); correct count / no trade date untouched;
unreadable clock → text unchanged; general lane end-to-end (model says 2 days → shipped AND saved as 5); per-lane source
check that the check precedes the save (×5).
**Mutation** — helper returns input text → **2 red**; inventory lane's call removed → **1 red**.
**Sweep** — lanes that ship model text: main ✓ (P2 of ASK-QUALITY-2), council ✓ (Check 7), these 5 ✓ now. Not covered:
`agent-composer`, `pending-action`, `save-plan`, `nav-fastpath`, `background-task` — fixed/template replies or composer
specs, not model prose about dates; listed, not changed.
**Not done** — the deliverable's HTML body is not rewritten: `generateDeliverable` has already stored it in
`aria_task_outputs` before the lane sees it, and correcting only the response copy would make shown ≠ stored. A fix there
belongs inside `deliverables.ts` (before its insert). Listed.
**Cost** — no LLM call; one cached `businesses.timezone` read per turn on these lanes.
**Gates** — tsc 0 · vitest 440 / 3597 green · eslint 0 · eval 34/34 · canon rail pass.

---

## PHASE 4 — planner: no plan → next lane, not a forced promotion question

**Premise verified** — `strategies/action-planner.ts`: when `planAction()` returned null the lane stored and returned a fixed
"what type of promotion (e.g. 10% off…) and when should it start?" for ANY planTrigger request (roster, stock, price).
**Changes** — that exit now logs and returns `null` (DECLINE); the spine offers the next candidate (normally `main`).
Nothing stored, nothing staged. The old block is described in a SUPERSEDED comment; header note updated.
**Verify** — new `planner-null-fallthrough.test.ts`: null plan → lane returns null, `upsertConversation` never called, no
pending_action write; CONTROL: a real plan still stages the fork card.
**Mutation** — restored the old file → **1 red**.
**Sweep** — other fixed promotion-specific fallbacks in Ask lanes: `grep "what type of promotion"` → 0 left. Planner
DECLINE exits now: non-plannable (ASK-QUALITY-2 P7) and null (this).
**Risk recorded** — the retired fallback's stated reason was the main model looping on clarifying questions. Main now has
full business context + tools; not exercised live (no session). If a loop reappears, the fix belongs in main's prompt,
not a promotion-only canned reply.
**Gates** — tsc 0 · vitest 441 / 3599 green · eslint 0 · eval 34/34 · canon rail pass.

---

## PHASE 5 — propose-only in Works and inside the executor (defence in depth)

**Premise verified** — `executeAction(` callers: 3. Chat lane + `/api/aria/ask/action` already gate on `isProposeOnly()`
(ASK-QUALITY-2 P6). `works/run.ts:183` called the executor with only its capability table in front of it — today that
table marks `bulk_price_update` and `create_roster` `propose_only`, so the `cap.gate !== 'auto'` branch already skips them;
the gap was latent (one table edit away), not live. The executor had no propose-only check.
**Decision** — ASK-QUALITY-2 deliberately left the executor alone ("a reviewed plan may legitimately execute → founder").
This sprint's own instruction covers that branch, and the sweep found **no** live path that executes a reviewed
propose-only plan (3 callers, all now gated), so the executor guard changes no reachable behaviour. Recorded: **if a
reviewed-plan execute path is ever built, it needs an explicit, owner-approved override — not a removal of this check.**
**Changes** — `action-executor.ts`: `isProposeOnly(action)` refused at the chokepoint after the kill switch, before the role
gate; logged to `aria_action_log` as `refused / propose_only`; nothing written. `runAction` exported (doc: test-only).
`works/run.ts`: `else if (isProposeOnly({ type: cap.id }))` before the executor branch → step `skipped`, same shape as the gate
branch (row left pending for the approve path).
**Tests** — new `executor-chokepoint.test.ts` (4): both propose-only types refused + logged + 0 data writes; Works guard
precedes `executeAction` (source-level — the branch is unreachable through `runPlan` while the capability table gates
first); no non-test file imports `runAction`. **Rewritten (not deleted):** `action-targets.test.ts` — 5 bulk_price_update
backstop cases now call `runAction` (the executor refuses that type outright now); comment in file says why. Coverage of the
bulk-price mass/target logic is kept.
**Mutation** — executor guard disabled → **2 red**; Works guard disabled → **1 red**.
**Sweep** — `executeAction(` production callers: 3, all gated before the call, plus the chokepoint. `runAction` importers
outside tests: 0 (test-enforced).
**Gates** — tsc 0 · vitest 442 / 3603 green · eslint 0 · eval 34/34 · canon rail pass.

---

## PHASE 6 — floating panel and POS Ask show the staged action (never auto-execute)

**Premise verified** — `/api/aria/ask` returns `action: { action: 'fork', planned, propose_only }` for a staged action.
`AriaFloatingPanel` read only `reply/response/conversation_id`; `/pos/ask/page.tsx` handled `action.action === 'export'`
only. Both dropped the card: the owner got "Choose how to proceed:" with nothing to choose.
**Changes**
- new `src/lib/aria/staged-action.ts` — pure decider for each tap (`stagedTap`, `rejectSettled`, `stagedShownState`), built
  on `actionDecisionRequest()` (no new approval path). Approve → host sends `confirm` as an ordinary turn (server's
  pending-action lane + every gate decide); Save as plan → `[ARIA_SAVE_PLAN]`; Reject → `/api/aria/ask/action` cancel only;
  Edit → prefill. Busy host / no conversation → nothing sent, said so.
- new `src/components/aria/StagedActionCard.tsx` — thin shell around the **reused** `ActionApprovalCard`; its skin is scoped
  under `.aria-staged` (the Ask surface's stylesheet is route-scoped with `*`/`body` rules and must not load globally).
- `AriaFloatingPanel.tsx` — keeps the latest proposal (keyed so a newer one gets fresh buttons), renders the card above the
  input; Approve disabled-with-note while Aria is speaking.
- `pos/ask/page.tsx` — `proposal` on aria messages; card under the message; only the newest card keeps buttons;
  `sendMessage(content, display?)` so the owner's bubble reads "Yes, go ahead." / "Save it as a plan." instead of the raw
  `confirm` / `[ARIA_SAVE_PLAN]` sentinel.
**Verify** — `staged-action.test.ts` (11): each tap's outcome; reject never carries a confirmation word; only `cancelled`
counts as rejected; superseded card loses buttons; card reuses ActionApprovalCard; both surfaces render from
`proposalFrom(data.action)`. Vitest here collects `*.test.ts` only and does not transform JSX, so there is no DOM test of
the component; instead it was **rendered to static HTML** (tsx, react-jsx) as evidence: title, description, preview lines,
"Discount 10%", "12 items affected", "⚑ Nothing has run — waiting for you", Approve/Edit/Reject — no sentinels, no
`undefined`.
**Mutation** — busy guard removed from approve → **1 red**; POS page stops reading `proposalFrom(data.action)` → **1 red**.
**Sweep** — callers of `/api/aria/ask` that render answers: AskAriaTransition (card ✓), classic (own ActionPreviewCard ✓),
AriaFloatingPanel ✓ now, POS Ask ✓ now. `/api/pos/ask` (proxy, forwards `action`) has no UI caller in `src/` — listed.
**Not done** — not clicked through in a browser (no session). A conversation reopened from POS history does not
re-show a still-pending card (history rows carry no `action`). The floating panel does not show user turns, so an approval
is visible only as the card's "You approved this" + Aria's spoken result.
**Gates** — tsc 0 · vitest 443 / 3614 green · eslint 0 errors (3 pre-existing `<img>` warnings in pos/ask) · eval 34/34 ·
canon rail pass.

---

## PHASE 7 — BAS: draft save checked; /api/compliance/bas on the venue clock

**Premise verified** — `bas-agent.ts` `generateBasDraft` STEP 12 `await supabaseAdmin.from('bas_drafts').upsert(…)` with the
result discarded → a rejected save still returned `totalPayable` and `run()` still filed "BAS draft prepared". Route:
`getPriorQuarter()` and `getAuTaxCalendar()` used `new Date()` / `getMonth()` / `new Date(y,m,d)` (server clock; Vercel = UTC);
`days_until_due` = ms diff against UTC midnight. (`getCurrentQuarter()` was already venue-clock, Melbourne default, but the
route ignored the business's own zone.) Live: `businesses.timezone` exists (information_schema, read-only).
**Changes** — `bas-agent.ts`: upsert error checked → throws `bas_drafts save failed: …` (run() records it; draft route →
500 via withErrorCapture; cron's per-business catch skips that business). New pure `priorQuarter(q)`.
`compliance/bas/route.ts`: selects `timezone` with the owned-business read; `today = businessToday(tz)`,
`q = getCurrentQuarter(now, tz)`, `pq = priorQuarter(q)`, `days_until_due = ymdDiffDays(today, due)`, tax calendar dates
built as venue YYYY-MM-DD with `ymdDiffDays`. Response shape unchanged (same fields, same types).
**Verify** — `compliance/bas/route.test.ts` (3; process clock pinned to UTC like Vercel — **this box runs in
Australia/Melbourne, which hid the bug: the first version of the prior-quarter test passed on the old code; recorded and
fixed**): 31 Dec 14:30 UTC = 1 Jan AEDT → Q3 FY2027, due in 117 days; prior read = 2026-10-01; tax calendar 28 Jan = 27
days. `bas-draft-save.test.ts` (3): rejected save throws; success returns; priorQuarter across the FY boundary.
**Mutation** — throw removed → **1 red**; route restored to HEAD → **3 red** (after the TZ pin; 2 red before it).
**Sweep** — other server-clock BAS date math: `cron/bas-monitor` (`getCurrentQuarter()` with no tz, ms-diff day counts) and
`BasAgent.run()` (`getCurrentQuarter()` with no tz) — Melbourne default, not per-venue; listed, not changed (outside the
item's named files). Other discarded writes in bas-agent: 0 left in `generateBasDraft`.
**Gates** — tsc 0 · vitest 445 / 3620 green · eslint 0 · eval 34/34 · canon rail pass.

---

## PHASE 8 — RULE 7 error-discard sweep (5 routes)

**Premise verified** — each named route had at least one discarded `{ error }`; several turned a failure into an empty or
successful answer.
**Changes**
- `account/export` — rate-limit read error → 500 (it used to skip the one-per-hour limit); businesses read error → 500
  (used to export an empty file); any of the 4 table reads failing → 500 naming the table in the log (used to ship a file
  with a silent hole); audit insert error → logged loudly, export still returned (it also feeds the rate limit — noted).
- `account/delete` — **check only; what is deleted is unchanged** (purge RPC untouched). Audit insert error → logged.
  `auth.admin.deleteUser` error → 500 `{ error, data_deleted: true }` instead of `{ deleted: true }` with a login still
  live. Retry is safe: `purge_account_data()` (read live, read-only) returns `[]` when no businesses remain. The settings
  page already shows `d.error` on non-OK.
- `pos/customers/[id]` — GET: sales/loyalty history read errors → 500 (used to say "no purchases"). DELETE: read error → 500
  (used to be 404). Audit insert: `.catch` only saw throws; the returned `{ error }` is now logged.
- `pos/parcel-tracking` — `getBid` read errors throw (→ 500 via withErrorCapture; used to list 0 parcels); GET list error →
  500; PATCH existing read `.single()` → `.maybeSingle()` + error → 500 (was 404); delivered activity insert's error logged
  (still not awaited).
- `cron/causal-analysis` — subscriptions read error → 500 (used to report a clean run over 0 businesses); events read error
  → recorded per business; `intelligence_events` update and `aria_business_memory` insert errors → recorded, and
  `events_analysed` / `patterns_written` count only what was stored.
**Verify** — `src/app/api/rule7-sweep-a.test.ts` (12) — one failing read/write per case, plus an export CONTROL.
**Mutation** — all five routes restored to HEAD → **11 red**, control green.
**Sweep (listed, not changed — outside the named routes)** — `pos/customers/[id]` GET history uses `.neq('status','voided')`
(purchase history, not revenue; RULE 6 notes drafts/refunds) · parcel PATCH update keyed on `id` only (existing row is
business-verified first) · parcel `getBid` trusts `user_active_business` without re-checking ownership (authz → listed) ·
`cron/bas-monitor` per-business `catch {}` swallows silently.
**Gates** — tsc 0 · vitest 446 / 3632 green · eslint 0 · eval 34/34 · canon rail pass.

---

## PHASE 9 — off-sale-path POS routes stop awaiting `ariaObserve`

**Premise verified** — `await ariaObserve` in routes: `pos/sales-history/[id]` (void), `pos/cash-sessions/[id]` (close with a
significant variance), `pos/transfers/[id]/transition` (reconcile with negative variance) — in-line, inside try/catch;
`cart-line-actions` already in `waitUntil` (FIX-SAFETY-1); `cron/aria-brain` ×2 (a cron — awaiting is correct there).
**Changes** — the three routes: the same `try { … ariaObserve(…) } catch` block now runs inside
`waitUntil((async () => { … })())` (the create-sale / cart-line-actions pattern). Observation payloads unchanged; response
no longer waits on a model call + createDecision.
**Verify** — `src/app/api/pos/observe-off-path.test.ts` (6): each of the 4 routes still has its observation and it sits in
a waitUntil block; a rail over **every** `src/app/api/pos/**/route.ts` fails on any in-line `await ariaObserve(`.
**Mutation** — cash-sessions route restored to HEAD → **2 red** (its own case + the rail).
**Sweep** — `await ariaObserve` in `src/app`: 6 → 3 in waitUntil (+ cart-line-actions), 2 in `cron/aria-brain` (cron, left).
Source-level proof; no route was exercised against a live model.
**Gates** — tsc 0 · vitest 447 / 3638 green · eslint 0 · eval 34/34 · canon rail pass.

---

## PHASE 10 — waste agent weather columns; outcome-learning RULE 6 traps

**Premise verified, and wider than stated** — live `information_schema`: `businesses` has `lat`, `lng`, `business_state`;
**no** `latitude`, `longitude` or `state`. The waste agent selected `latitude,longitude,state` → PostgREST rejects the whole
select → `biz` null → weather multiplier never ran. `outcome-learning.ts` `runOutcomeChecks`: revenue verdict on
`neq('status','voided')`; stock verdict on `pos_products.stock_quantity` (the column exists, but stock on hand is
`pos_outlet_inventory.items_on_hand`; Sip: 3 low by items_on_hand vs 4 by stock_quantity).
**Changes** — waste agent: `select('lat,lng,business_state')`, forecast uses `biz.lat/biz.lng`, read error logged.
outcome-learning: both revenue windows `eq('status','completed')` (as its own `revenueCents()` already does); low-stock
count from `pos_outlet_inventory` (`pos_products!inner(is_active)` + `items_on_hand <= 2`, same threshold/scope); read errors
now throw → the existing catch sets `'unknown'` (a failed count used to read as 0 → `'positive'`).
**Verify** — `src/lib/agents/sweep-a-rule6.test.ts` (2): the fake client rejects unknown `businesses` columns like PostgREST;
waste agent selects the real columns and calls open-meteo with the venue's lat/lng. outcome-learning: source-level (no
`neq voided`, no `stock_quantity`, items_on_hand ≤ 2 on pos_outlet_inventory) — `runOutcomeChecks` was not driven end to end.
**Mutation** — both files restored to HEAD → **2 red**.
**DATA GAP (founder)** — **0 of 6 businesses have `lat`/`lng` set**, so the waste agent's weather still will not run until
onboarding stores coordinates. The fix makes it able to; the data does not exist yet.
**URGENT — same bug, PARKED (not fixed here: each revives a dead model-calling path, which needs a RULE 11 cost line and a
decision that it should come back):**
- `api/aria/daily-briefing/route.ts:170` selects `latitude, longitude` → the owner-ownership read fails → **404 "Business not
  found" for every owner** (callers: daily-briefing page, DailyBriefingModal ×3, RetailDashboard legacy path,
  WarehouseDashboard). Fix = `lat, lng` and `:230-231` read `.lat/.lng`.
- `lib/agents/labour-optimisation-agent.ts:118` selects `latitude,longitude,state` → `biz` null → agent returns with no
  decisions for every business (cron `labour-optimisation`, proposal-council). Fix = `lat,lng,business_state`.
- `api/aria/first-insight/route.ts:25` selects `state` → `{ insight: null }` always (FirstInsightBanner). Fix = `business_state`.
**Sweep** — `neq('status','voided')` remaining in `src` (non-test): **84** — out of this item's files; listed (phase 13
covers the dashboard/locations ones the coordinator named).
**Gates** — tsc 0 · vitest 448 / 3640 green · eslint 0 · eval 34/34 · canon rail pass.

---

## PHASE 11 — computed zone labels instead of a typed "AEST"

**Premise verified** — 64 lines in `src` name `AEST` (excl. evals/tests/leading comments). Most are helper names
(`toAESTStart`…) or comments. Label literals that reach the **model or a server message**: 7 sites in 5 files. Today
(20 Dec) Melbourne is AEDT, so every one of them was wrong for Melbourne, and wrong all year for SA/WA/QLD venues.
**Changes** — label from `zoneAbbreviation()` (date-au, DST-aware), matched to the zone the figure is actually computed in:
- `get-business-context.ts` ×2 (week line) → `zoneAbbreviation(tz)` — the same `tz` that builds the week boundary.
- `ask/facts-packet.ts` ×3 (`this week…`, `today since midnight…`, fallback label) → `windowZone()` = the date-au default
  zone (Melbourne), because this file's boundaries are computed with no tz. Label now matches the boundary; the boundary
  itself not being venue-zoned is listed below.
- `ask/strategies/main.ts` (weekly tracking line) → `zoneAbbreviation(ctx.timezone)`.
- `api/marketing/aria-generate` (best send time prompt) → "in the business's local time, <venue label>".
- `cost-guard.ts` — **the message was false, not just mislabelled**: the spend day is keyed by the **UTC** date, so the
  limit resets at UTC midnight (11:00 am AEDT), not "midnight AEST". Now: "Resets Mon 21 Dec at 11:00 am AEDT." via
  `formatVenueInstant` in the venue's zone (Perth: 8:00 am AWST).
**Verify** — `zone-labels.test.ts` (7): no bare `AEST` in code of the 5 files; cost-guard reset text for Melbourne and Perth.
**Mutation** — 5 files restored to HEAD → **7 red**. **Mutation episode recorded:** the first source check matched only whole
quoted strings and stayed green on 2 of the 5 old files (template literals with quotes inside `${…}`); rewritten to a plain
`\bAEST\b` over comment-stripped code, then trailing comments also stripped — final: 7/7 red on old, 7/7 green on new.
**NOT done — UI labels (listed, each needs a decision about which clock the job actually runs on, and several are in the
UI agent's pages):** InventoryReportsPanel `send_hour_aest` · SchedulePDFButton `{h}:00 AEST` · settings/reports "Send time
(AEST)" · ask-aria/intelligence "6pm AEST"/"Daily at X:00 AEST" · pos/settings/reorder-schedule · MenuBuilderClient
"(AEST)" ×4 · pos/outlets `?? 'AEST'` · fixed-UTC-cron descriptions ("2am AEST" admin/system + aria-controls, "6am AEST"
agents ×2, "1am AEST" xero, "3am AEST" segments, "Monday 8 AM AEST" weekly-reports, winback "Best time") — those cron
times are UTC schedules and are an hour off during DST; the honest label needs the cron's UTC time rendered per zone (the
FIX-HONESTY-1 scheduled-reports pattern). Marketing copy ("AEST timezones", vs-page "AEST-aware") left as marketing.
Also listed: facts-packet's week/today boundaries use Melbourne, not the venue zone.
**Gates** — tsc 0 · vitest 449 / 3647 green · eslint 0 · eval 34/34 · canon rail pass.

---

## PHASE 12 — (coordinator add, sweep-b items 1+2) dashboard chart, pulse and locations on venue days + the revenue rail

**Premise verified** — both 7-day charts (`components/dashboard/RevenueChart.tsx`, the inner `RevenueChart` in
`RetailDashboard.tsx`) fetched raw `/api/pos/sales`, kept `status !== 'voided'`, keyed by `created_at.split('T')[0]` (UTC
day) and built day keys with `toISOString()`. The pulse made four `/api/pos/reports` calls with UTC dates built in the
browser; the route itself grouped `daily` by `created_at.slice(0,10)` and ignored its read errors. Locations summed
`!== 'voided'`. Siblings found: `ProWidgets` live ticker and `/pos/dashboard` also sent UTC `today`; **`/pos/dashboard`'s
chart read `d.total_revenue`, a key the route never sends → every bar was $0.**
**Changes**
- new `src/lib/pos/daily-series.ts` — `venueDailySeries()` (venue-local day per row, optional zero-fill) and
  `pulseFromSeries()` (the pulse's existing windows, counted in venue days).
- `/api/pos/reports` — venue tz (`resolveBusinessTimezone`) for defaults and `toAESTStart/End(…, tz)`; `daily` grouped by
  venue day; additive `?days=N` (N venue days ending today, zero-filled) and additive `today/from/to` in the response;
  RULE 7: business and sales read errors → 500. Revenue statuses unchanged (`REPORTABLE_STATUSES`, the rail).
- both charts → `/api/pos/reports?days=7`; pulse → one `?days=15` call + `pulseFromSeries`; ProWidgets ticker → `?days=1`
  (re-evaluated each poll, so it also rolls over at the venue's midnight); `/pos/dashboard` → `?days=1` / `?days=8` and
  reads `revenue` (fallback `total_revenue`), weekday from the venue date at noon.
- `dashboard/locations` — `classifySale` / `sumSales(...).net` from `lib/pos/revenue`; transactions = completed only.
**Verify** — `src/lib/pos/daily-series.test.ts` (9; process clock pinned to UTC): 9:30 am Melbourne sale → that Melbourne day;
zero-fill; refund nets off; pulse windows; route `?days=7` at 22:30Z on the 19th → today `2026-12-20`, 14…20 Dec, rail
statuses; route read error → 500; source checks on the 3 surfaces.
**Mutation** — route + 3 surfaces restored to HEAD → **5 red**.
**Recorded, not changed** — the pulse's windows overlap by one day (week = d-7…d0 and last week = d-14…d-7, both 8 days) —
pre-existing, preserved exactly; `getRevenueForRange`/`getRevenueSnapshot` still use the Melbourne default zone (no tz
parameter) — this route now honours the venue zone directly; for Sip (Melbourne) the numbers are identical.
**Gates** — tsc 0 · vitest 450 / 3656 green · eslint 0 errors (1 pre-existing `<img>` warning; the new
unnecessary-dependency warning fixed) · eval 34/34 · canon rail pass.

---

## PHASE 13 — (coordinator add, sweep-b items 3+4) RULE 7: supplier-reorder, marketer, highlights, ad impressions, shift analysis

**Premise verified** — every named file discarded at least one `{ error }`.
**Changes**
- `aria/supplier-reorder` — supplier / products / sales-velocity read errors → 500 (they read as "not found" / "no products"
  / "nothing sold", producing a guessed draft order); supplier read now also `.eq('business_id', bid)` (was keyed on id
  alone — tightening only); `aria_ai_calls` insert error logged (RULE 11 ledger).
- `community/owner/highlights` — GET read error → 500; POST latest-story and display-order read errors → 500 (they saved an
  empty highlight / put it first); DELETE error → 500 (check only — same delete, same scope).
- `community/owner/marketer` — `rules` upsert error → 500 (owner was told autopost limits were saved when they were not);
  `drafts` DELETE error → 500 (check only); `plan` GET error → 500, best-times reads log and keep their default fallback;
  **`post-all`: if the "posted" mark fails the draft stays `approved` and the next post-all publishes it again** — the error is
  now logged and reported per draft as additive `status_saved: false`; drafts read error → 500.
- `pos/ad-impressions` (the ad-network's write path) — campaign read error → 500 (was 404); **impression insert error → 500
  (was ok — advertiser counts silently short)**; GET read error → 500 (AdRotator already treats non-OK as no ads).
  `pos/ad-campaigns` was already checked (LIVE-REPAIR-5) — 0 changes.
- `aria/shift-analysis` — report/sales read errors → 500; `aria_ai_calls` insert error logged; and in the same lines, RULE 6:
  completed sales only via `classifySale` (was `!== 'voided'`) and hourly buckets in the **venue's** clock hour (were UTC
  hours handed to the model as if local — a 9 am Melbourne rush read as "22"). RULE 11: prompt content changed (correct
  hours), not size — same model, same max_tokens, $/business/day unchanged.
**Verify** — `src/app/api/rule7-sweep-a-b.test.ts` (13).
**Mutation** — 8 route files restored to HEAD → **13 red**.
**Listed, not changed** — supplier-reorder sizes orders from `pos_products.stock_quantity` (RULE 6: stock on hand is
`pos_outlet_inventory.items_on_hand`) and counts sale items of every sale status; marketer best-times use server-clock
`getDay()/getHours()` (UTC on Vercel).
**Gates** — tsc 0 · vitest 451 / 3669 green · eslint 0 · eval 34/34 · canon rail pass.
