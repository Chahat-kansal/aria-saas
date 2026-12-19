# RUN — ASK-QUALITY-2 (autonomous, founder not watching)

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
