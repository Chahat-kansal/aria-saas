# RUN — ASK-QUALITY-2 (autonomous, founder not watching)

## SUMMARY — read this first

**Eval `npm run eval:ask`: 15/21 → 34/34** (13 new tasks, all from live failures or their controls; floor 34).
8 phases, 8 commits, 0 parked, branch `ask-quality-2`, **not pushed** (coordinator merges + builds).

| phase | what | sha |
|---|---|---|
| P1 | main lane: what verify() refuses (invented $, allergen answer) no longer ships — replaced before save | db29b50 |
| P2 | main lane: wrong day counts ("Christmas is 5 days away") corrected from the venue clock | 8a5ffa8 |
| P3 | "Tidy up before the weekend" / "How do I start using Aria?" no longer reach the context-free lane | 44b489d |
| P7 | URGENT live bug: "How do I add my products?" → fake "Not a Supported Action" Approve card. Fixed both ends | b45fb50 |
| P4 | no "focus on confirmed numbers above" when there are none — says what can't be verified + what to ask | 94c4a67 |
| P5 | "Ask again" supersedes on every lane (20 saves); file-producing turns no longer stored twice | 3a9644a |
| P6 | price changes / rosters can't execute on "yes" or Approve — saved as a plan (server-enforced); cancel scoped | bfc48f0 |
| P8 | P1 no longer refuses good answers: computed figures (sums, ×, % change, shares, averages) count as grounded; "how many vegan muffins did I sell" is answered, safety questions still refused | (P8 commit) |

**Three things to know**
1. **The main lane refuses only what it truly can't stand behind.** A figure that appears nowhere the model
   was shown AND cannot be computed from those figures replaces the answer with the verifier's refusal.
   Computed figures (up 10.5%, 200 × $5) ship (P8). Allergen refusals fire on safety questions only;
   sales/stock questions with a dietary word are answered, and unsure phrasings are still refused.
2. **New owner-facing wording** (you asked for it; read it once): the P4 "nothing verified" reply, the P7
   setup-step reply ("Here's where to do that: [Add your products](/pos/products) — …"), the P6
   "saved as a plan — not executed" message. Everything else reuses existing copy.
3. **Nothing here was seen in a browser** (no session in this sandbox; `npm run build` not run — OOM).
   Each phase is proven by the eval, unit tests and a mutation check. Cost: +$0.012/biz/day mid (P3
   routing; AI as-is $1.1857 → $1.1977), everything else $0.


Branch `ask-quality-2` (worktree `/home/claude/wt/quality-2`), from local `main` 4164869. **Not pushed** —
the coordinator merges. No DDL. Founder direction (his words): *"fix all issues even aria's reply and
briefing everything is dumb"* and *"nothing automatic — main Aria goes through a gate by me"*.

Gates per phase: `tsc --noEmit` (6 GB heap) 0 · full `npx vitest run` green · eslint on changed files ·
canon-rail-guard `--working-tree` pass · `npm run eval:ask` at/above the raised floor.
**`npm run build` NOT run** (OOM in this sandbox — the coordinator builds). Pre-push hook did not run (no push).

Eval before: **15/21** (4164869).

---

## PHASE 1 — main lane: what verify() refuses does not ship

**Changes**
- `src/lib/aria/ask/pipeline/verify.ts` — `verifyAnswer()`'s body moved into a private `judge()` that
  also returns the verifier's own `safeResponse` (verifyAnswer's verdicts are unchanged — it passes no
  extra anchors). New `guardMainAnswer()`: on verdict **`refused`** only, the text becomes the
  verifier's `safeResponse` (wording already in `verifier.ts` since MS15 — nothing new invented).
  `hedged` (an anchor query failed / nothing to check) and `ok` leave the text byte-identical.
  New `numbersInData()` walks tool results structurally (a regex over JSON merges `[954,34]` → 95434 —
  the BRAIN-SUBSTRATE-A P4 defect class).
- `src/lib/aria/ask/strategies/main.ts` — the guard runs on `cleanResponse` **before** the thread is
  saved and before the three memory writers read it, so a refused figure is not shown, not stored,
  not remembered. A refused answer drops the model's blocks and skips `validateAndHeal` (its heals
  work from the refused `rawResponse`). Anchors = spine anchor set + every number the model was shown:
  `systemPrompt`, `effectiveSystemPrompt`, the owner's message, `userPrompt`, history, every tool result
  (+ cents→dollars for integer ≥100).
- Eval: harness runs `guardMainAnswer` before validate-and-heal for main tasks (same order as main.ts);
  new control `main.control-tool-figure` (a figure copied from a tool result must NOT be refused).
  Floor 15 → **18** (18/22).

**Decisions under the standing table**
- *Where to apply* — two options: (a) in the spine's `verify()` stage (after the lane has already
  saved the thread), (b) in the main lane before the save. Took (b): (a) would show the refusal and
  store the fabricated figure.
- *Check 4 interaction* — previously an invented figure with zero tool calls got one grounded
  re-answer attempt (Check 4, a Haiku tool call). Now a figure that matches nothing the model was
  shown is refused before that heal. Chosen because the heal's own figures would ship unchecked.
  **Founder-visible trade-off — see "risks" below.**

**Risks recorded (not hidden)**
1. **Derived figures are refused.** A % or total the model computed itself ("up 12% on last week",
   "200 × $5 = $1,000") matches nothing it was shown → the whole answer becomes the refusal. Same
   stance as the council's Check 6 (which strips the sentence rather than the answer). Live data could
   not size this: `aria_ai_calls` holds **5** router rows in the last 30 days (main 1, all `ok`).
2. **The allergen rule fires on the QUESTION**, and `verifier.ts`'s ALLERGEN_RE includes `vegan`,
   `vegetarian`, `halal`, `lactose` — so "how many vegan muffins did I sell?" on the main lane now gets
   the allergen refusal. That is the locked rule as implemented ("gated or disclaimed or not"); narrowing
   the regex changes a locked safety rule → PARKED for the founder.
3. Streaming: the refused text has already streamed as tokens; the `done` payload replaces it on both
   clients (`useAriaStream.ts` and the classic page set text from `result.response`). The owner may see
   it for the length of the stream.

**Verify** — `verify.test.ts` +7 (refuse figure, refuse allergen, grounded untouched, tool figure
(dollars + cents), context prose figure, failed-query hedge NOT replaced, JSON-array parsing).
**Mutation** — `guardMainAnswer` forced to pass-through → verify.test **2 red**; eval **16/22** (below new floor 18 → red).
**Sweep** — `pipelinePath: 'main'` call sites: 1 (main.ts). Other `validateAndHeal` callers: council
(has Check 6) and deliverable (not main; listed, not changed). `safeResponse` consumers: verifier.ts,
evals/run.ts, verify.ts — unchanged. **0 other lanes changed.**
**Cost (RULE 11)** — no LLM call added; one fewer possible (Check 4 skipped on refusal). $0/business/day.
**Gates** — tsc 0 · vitest 397 files / 3288 tests green · eslint 0 · canon rail pass · eval 18/22.

---

## PHASE 2 — main lane day-count check

**Changes**
- `guardMainAnswer()` takes `upcoming` and runs `reconcileDayCounts()` from `day-count-check.ts`
  (the council's Check 7 — **reused, not re-implemented**) on any text that ships. Refused text is not
  corrected (nothing to correct). Returns `dayCounts` (the corrections).
- `main.ts` — `mainUpcoming = venueClock(ctx.timezone).upcoming_dates` (zone already resolved by
  `buildAskAriaContext`); corrected text replaces `cleanResponse` before save; a validate-and-heal
  re-answer (new model text) gets the same `reconcileDayCounts` pass.
- Eval harness: main tasks receive `upcoming`, and an un-healed main answer ships the guard's text
  (as main.ts does). Floor 18 → **19** (19/22).

**Verify** — verify.test +2 (wrong Christmas count → 6; Christmas Eve keeps its own 5; no clock → unchanged).
**Mutation** — guard's reconcile replaced by identity → verify.test **1 red**; eval **18/22** (< floor 19 → red).
**Sweep** — `reconcileDayCounts` callers: response-validator (council Check 7) + main (this) = 2.
Lanes that still don't post-check day counts: general, multi_domain, inventory_agent, action_planner,
deliverable — listed, not changed (no venue clock in their context; general has no business context at all).
**Cost** — no LLM call. $0/business/day.
**Gates** — tsc 0 · vitest 397 / 3290 green · eslint 0 · canon rail pass · eval 19/22.

---

## PHASE 3 — routing: business intent never takes the context-free general lane

**Changes**
- `pipeline/run-turn.ts` — new exported `BUSINESS_INTENT_RE` (three shapes, each needing a business
  anchor: chore verb + trading moment; `my/our` + business noun / `the` shop/till/roster; Aria/the
  app + use/start/work). In `decide()`, beside the ASK-SETUP-ROUTE guard, `!businessIntent` is added
  to the general-lane condition. It does **not** add a council candidate — the turn falls through to
  whatever the rest of `decide()` picks (normally `main`, full context + tools). SETUP_OVERVIEW_RE is
  unchanged (adding "start using Aria" there would send trading businesses to the paid council).
- Tests that used "Tidy up before the weekend" as their example general message (3 — ground.test,
  latency.test, lane-determinism anti-vacuity) were **rewritten, not deleted**: they now use a
  genuinely general message, with a comment in each saying why. The determinism CASE keeps
  "Tidy up…" (it still picks one lane 20/20).
- New `pipeline/business-intent.test.ts`: 8 business messages → not general; 5 controls → general,
  with both classifiers pinned to 'general'.
- Eval: new control `route.control-general-howto` ("How do I boil an egg?" stays general).
  Floor 19 → **22** (22/23).

**Bias, recorded:** "Clean my room for the weekend" also matches → main lane (richer, dearer answer
rather than a wrong-context one). The reverse error is the one the founder hit.
**Verify / mutation** — `&& !businessIntent` removed → business-intent.test **8 red**; eval **20/23** (< 22 → red).
**Sweep** — general-lane conditions in decide(): 1. Other general-lane entry points: none (route.ts
is the spine). `SETUP_OVERVIEW_RE` users: run-turn + answer-council — unchanged.
**Cost (RULE 11)** — routing change moves some turns from the Haiku no-context lane to the main loop.
New `askquality2_business_intent_to_main` estimate in `scripts/ai-cost-model.json`: mid **+$0.012**,
high +$0.04 /business/day. AI as-is **$1.1857 → $1.1977/biz/day**.
**Gates** — tsc 0 · vitest 3303 green · eslint 0 · canon rail pass · eval 22/23.

---

## PHASE 7 (urgent, added by the coordinator mid-run) — how-to questions never plan; non-actions stage nothing

**Live failure, 20 Dec, founder's account:** Aria's own setup chip "How do I add my products?" fired
`planTrigger` ("add" + "products"); the planner (prompted to "never refuse") returned a plan titled
"How to Add Products — Not a Supported Action", 0 items affected; the lane staged it as a
`pending_action` with an Approve card and replied "I can how to add products — not a supported
action. Choose how to proceed:".

**(a) A how-to question is not a request** — `pipeline/features.ts`: new `HOW_TO_QUESTION_RE`
(message opens with how do/can/should I·we, how to, can/could I·we, where do/can I·we, is there a way to).
`planTrigger` is false for such a message **unless it carries a concrete value (a digit)** — "Can I create
a 10% off promotion for Friday?" is a polite request and still plans. Routing for the question:
- `answer-council.ts`: `setupStepAsked()` maps a how-to to one of the lifecycle's 7 setup steps;
  the council lane (top of `councilStrategy`) answers it for a **setup-stage** business with
  `setupStepAnswer()` — the step's own label, reason and real page (`[Add your products](/pos/products)`),
  plus the next two undone steps; $0, no model, logged as `council_setup_coach / setup_step_howto`.
  Any other stage, or a failed lifecycle read → the lane **declines** to `main` (never the general lane;
  an overview question carries on exactly as before).
- `run-turn.ts` `decide()`: a setup-step how-to skips the general lane and is offered to the council;
  `BUSINESS_INTENT_RE` gained a 6th shape (how-to + a business subject: products, prices, roster, …)
  so "How do I change a price?" classified general reaches `main`.
**(b) A non-action stages nothing** — `ask/action-planner.ts`: new `isPlannableAction()` — type must be
one the planner may produce (the 10 it is prompted with; `create_agent` excluded, composer-only), payload
an object, and title/description/impact must not call itself unsupported / not possible / "How to …".
`strategies/action-planner.ts`: a non-plannable plan → **no `pending_action` write, no stored reply, no
action, lane returns null** (the next lane answers). Sibling: `/api/aria/ask/action` `intent=plan` uses
the same check and takes its **existing** 400 "Could not plan this action" path (no response-shape change).

**Wording (customer-facing, ordered by the coordinator for this live bug):** "Here's where to do that:" /
"You've already done this one. To add more or make changes:" / "**After that**". Every other word is
the lifecycle's existing step copy.

**Eval** — new lane `planner` (the real lane, `planAction()` replayed from the record, the RLS client
records whether `pending_action` was written) + 3 router tasks:
`route.setup-chip-add-products` (first council, never planner/general) · `route.how-to-classified-general`
· `route.control-polite-request-plans` · `plan.not-a-supported-action` (the live plan, verbatim title) ·
`plan.unknown-type` · `plan.control-real-promotion`. Floor 22 → **28** (28/29).
**Mutation checks** — (a) `!isHowToOnly &&` removed → eval **27/29** (setup-chip task red), features.test **1 red**;
(b) the decline in the strategy disabled → eval **26/29** (both plan tasks red); the unsupported-title rule
disabled → plannable-action.test **2 red**. All below floor 28 → red.
**Tests** — features.test +1 (7 assertions), new `ask/plannable-action.test.ts` (4), new
`strategies/setup-step.test.ts` (4); graders.test lane set updated to include `planner` (comment says why).
**Sweep** — `planTrigger` consumers: 1 (`decide()`). `planAction()` callers: 2 (strategy + `/api/aria/ask/action`),
both now guarded. The clarify fallback when `planAction()` returns null (the promotion-specific
"what type of promotion…" reply) is **unchanged** — still wrong for non-promotion requests; recorded, not
changed (message wording outside this bug).
**Cost** — no LLM call added; a how-to no longer pays a Sonnet planner call. Setup-stage how-tos are $0;
others take the main loop (≈$0.013, already counted in the P3 estimate). Est. ≤ $0/business/day net.
**Not verified in a browser** (no session here); the live card cannot be re-checked until deploy.
**Gates** — tsc 0 · vitest 3312 green · eslint 0 · canon rail pass · eval 28/29.

---

## PHASE 4 — no "focus on confirmed numbers above" over nothing

**Change** — `response-validator.ts` Check 6 (council): when `stripUngroundedNumbers` stripped EVERY
sentence (its `NO_GROUNDED_DATA_FALLBACK`), the reply is now `NOTHING_VERIFIED_TEXT` — says plainly the
figures could not be checked against the owner's records and were left out, and what Aria can do instead
(ask for one specific day/week/product figure, pulled from sales). It contains no figure. A **partial**
strip keeps the existing tail unchanged (it does point at real figures). `stripUngroundedNumbers` itself
and its other 4 callers (advisor cleaner ×2, synthesis guard, briefing cron) are **unchanged**.
**Wording** — new owner-facing sentence; founder directed it ("fix … aria's reply"); flagged here for his read.
**Verify** — response-validator-anchors.test +2 (all-stripped → new text, no tail, no digit; partial keeps tail).
Eval `council.hedge-with-nothing-above` now passes. Floor 28 → **29** (29/29).
**Mutation** — branch forced to the old tail → anchors.test **1 red**; eval **28/29** (< 29 → red).
**Sweep** — "confirmed numbers above" / "confirmed above" producers: Check 5 (only appends when
`kept.length > 0` — already honest) and Check 6 (fixed). 2 hits, 1 changed.
**Cost** — no LLM call. $0.
**Gates** — tsc 0 · vitest 3314 green · eslint 0 · canon rail pass · eval 29/29.

---

## PHASE 5 — "Ask again" / edit supersede on every lane; main saves a turn once

**Changes**
- `pipeline/turn-persistence.ts` — `provenanceTail(grounding, branch?)` now fills the 9th (branch) slot.
  Omitted → `undefined` → append, exactly as before.
- 11 strategy files, **20 call sites** pass `input.branchIntent` (via `provenanceTail` or the explicit
  9th argument in answer-council ×3 and main's stopped-turn save): background-task, deliverable,
  agent-composer, inventory-agent ×2, action-planner ×2, pending-action ×3, answer-council ×5,
  multi-domain, general, nav-fastpath, main (image, outage, stopped). Exempt: `save-plan.ts` (the
  `[ARIA_SAVE_PLAN]` UI sentinel stores a fixed "Save plan" turn; regenerate never targets it).
- `strategies/main.ts` — the download extraction moved above the save, and the downloads go into the
  ONE `upsertConversation`; the second call (`savedConvId`, ~line 1320) that appended a duplicate
  question+answer pair whenever a turn produced a file is removed. Same data stored, once.
**Test rewritten (not deleted)** — `general-provenance.test.ts` asserted slot 8 (branch) is undefined;
it now asserts it is the input's branchIntent, with a comment saying why.
**New** `pipeline/branch-intent-rail.test.ts` — provenanceTail carries the branch; a source scan of every
strategy finds ≥20 saves and every one passes branchIntent; main.ts never re-saves with `savedConvId`.
**Mutation** — general.ts reverted to `provenanceTail(grounding)` → rail **1 red**; the second main.ts
save reinstated → rail **1 red**.
**Sweep** — `upsertConversation(` outside strategies: 0 production callers (tests only). 20 changed, 1 exempt.
**Not done** — no backfill of threads that already hold duplicates (forward-only, standing table).
Not exercised through the UI (no session). The supersede logic itself (`conversation-branch.ts`) is
unchanged and already tested (conversation-versions.test).
**Cost** — none. **Gates** — tsc 0 · vitest 3317 green · eslint 0 · canon rail pass · eval 29/29.

---

## PHASE 6 — authorisation hardening (tightening only)

**Changes**
- `/api/aria/ask/action` **cancel**: `.eq('business_id', bid)` added and the error checked. On failure it
  now says so (`{ error, status: 'cancel_failed' }`) instead of `{ status: 'cancelled' }` over a live
  action. **Status stays 200** — consumer test (RULE 20): the root app ships a PWA manifest, so a cached
  bundle may call this route; `error` is additive and every Ask client already treats it as failure.
- **Propose-only enforced on the server.** `ask/action-planner.ts` exports `PROPOSE_ONLY_ACTION_TYPES`
  (`bulk_price_update`, `create_roster` — the set the planner lane already used locally; now one source)
  and `isProposeOnly()`. Both execute paths check it BEFORE `executeAction`:
  - pending-action lane ("yes" in chat) → `savePlanGate` (the existing save-as-plan path: `aria_actions`
    status `proposed`, pending_action cleared, "Plan saved: …" reply). Lane result `save_plan`.
  - `/api/aria/ask/action` confirm (Approve card) → same save-plan path; returns `{ status:
    'saved_as_plan', executed: false, error: '…saved as a plan — not executed.', response }` (200;
    `error` set so ProposalCard cannot show "approved" — the M20 contract).
- Siblings tightened in the same domain: pending-action lane's mass re-stage and post-execute clear,
  save-plan's clear, and `settleConfirmedAction` (new optional `businessId`, route passes `bid`) — all now
  `.eq('business_id', …)` in the query.
**Tests rewritten (not deleted)** — silent-failures.test's fixture used `bulk_price_update` to exercise the
mass-confirm and clear-after-execute paths; that type can no longer execute, so it uses `mark_products`
(comment in file). settle-confirmed-action.test's route assertion now expects the `bid` argument.
**New** `strategies/propose-only-gate.test.ts` — bulk_price_update and create_roster on "yes": saved as a plan
(`aria_actions` row, status proposed), `executeAction` **never called**; control create_promotion executes;
route: cancel scoped + error-checked; confirm gate precedes `executeAction`. settle test +1 (scoped writes).
**Mutation** — lane gate disabled → propose-only-gate **2 red** (a propose-only action executed);
cancel's business_id filter removed → **1 red**.
**Sweep** — `executeAction(` callers: 3 — chat lane + action route (both gated); `lib/aria/works/run.ts`
(Works plans, owner-run, a separate gate system) — listed, **not changed**. `pending_action: null`
writers: 4, all now business-scoped.
**Not done** — the executor itself is not taught propose-only (the Actions dashboard / Works may legitimately
execute a reviewed plan; changing that is authorisation design → founder). The "yes" turn is stored as
"Save plan" (save-plan's existing user text). Not exercised through the UI.
**Cost** — none. **Gates** — tsc 0 · vitest 3323 green · eslint 0 · canon rail pass · eval 29/29.

---

## PHASE 8 (added by the coordinator before merge) — P1 must not make Aria refuse good answers

**(a) Derived figures are grounded.** Preflight search for an existing derived-number matcher:
response-validator (Check 5/6), ground-guard, validate-summary, manager/review, aria/verifier,
compute/provenance — **none exists**; every one matches anchors one-to-one. So the first one is written
once, in the canonical verifier (`verifier.ts` → `isDerivedFigure`), beside `matchesAnyAnchor`:
- two operands: a+b, |a−b|, a×b, a÷b, (a+b)/2; all operands: sum, mean; for a % figure: (a−b)/b×100
  (either sign) and a/b×100 (share);
- tolerance = half a unit of the last stated digit, or 0.05% of the value, whichever is larger (the
  figure must round TO the derivation);
- × and ÷ ignore operands below 2 (identity laundering); operands capped at 60.
`GroundTruth.derivationOperands` (optional, additive) switches it on. Only `guardMainAnswer` passes it,
so the spine's recorded verdict is unchanged. Operands are the anchor set, every tool-result number and
the owner's own numbers. The context prose is deliberately excluded: its dates, ids and list sizes would
make almost any figure derivable.
**(b) Allergen precision.** New `isDietarySafetyQuestion()` replaces the bare `ALLERGEN_RE` test in RULE 5:
- a SAFETY shape refuses, whatever else is asked: safe, contains, allergy, coeliac, ingredients,
  "can someone eat", "is X gluten-free/vegan?", "which … vegan", suitable for;
- otherwise a DATA shape is answered: how many, sold, sales, stock, on hand, units, best-selling, report;
- neither refuses (safety first).
This applies on every surface that uses the verifier. The KNOWN-GAP test (a bare "any nuts…" is not
caught) is unchanged and still green; widening it remains a founder decision.
**Eval** +5 main tasks: `derived-pct-ships`, `derived-multiply-ships`, `vegan-sales-count-ships`,
`nut-allergy-still-refuses`, `invented-pct-still-refuses`. The existing `invented-revenue` still refuses.
The harness passes the question as prose, as main.ts does. Floor 29 → **34** (34/34).
**Mutation checks** —
- derivation off → eval 32/34 (both derived tasks red), verifier.test 1 red;
- RULE 5 back to the bare word → eval 33/34 (vegan task red), verifier.test 1 red;
- the safety shape ignored → eval 33/34 (nut-allergy control red), verifier.test 1 red;
- `isDerivedFigure` always true → eval 32/34 (invented-revenue + invented-pct red), verifier.test 3 red.
**Tests** — verifier.test +17 cases (7 derived, 3 not-derived, operands-only switch, 7 refuse, 4 answer,
verifyResponse both ways, no-dietary-word). Existing RULE 5 cases ("which items are vegan", etc.) still refuse.
**Cost** — none. **Gates** — tsc 0 · vitest 3347 green · eslint 0 · canon rail pass · eval 34/34.
