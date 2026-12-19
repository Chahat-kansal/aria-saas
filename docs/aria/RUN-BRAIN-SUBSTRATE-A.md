# RUN — BRAIN-SUBSTRATE-A (BRAIN-0 minus D1 · D1 OpenAI backup · BRAIN-2 eval harness)

Branch `brain-substrate-a`, worktree `/home/claude/wt/brain-a`, from `origin/main` at `ea766c4`.
Run autonomously under RULE 20. **Nothing pushed from this run** — the coordinator merges and pushes
(RULE 21's one push happens there). No DDL applied, none needed so far.

**`npm run build` was NOT run in any phase** — it OOMs in this 8 GB sandbox (shared with parallel
agents). The coordinator builds on Vercel. Gates run per phase: `tsc --noEmit` (6 GB heap), full
`vitest run`, `canon-rail-guard --working-tree`.

## SUMMARY — read this first

**4 phases done, 0 halted.** Branch `brain-substrate-a` (4 commits on `ea766c4`), not pushed — the
coordinator merges and pushes. No DDL written or needed. `npm run build` not run here (sandbox OOM);
tsc 0, vitest 386 files / 3,190 tests green and canon rail pass on every phase.

| phase | what | commit |
|---|---|---|
| P1 BRAIN-0 | direct-caller ratchet **169** (can only fall) · 5.5-shaping rail on direct callers (5 Opus routes now shape) · heal judge on `ARIA_CHEAP_MODEL` (classifiers + judge already were) | `89eff50` |
| P2 D1 | **OpenAI backup** (`gpt-6.1-terra`, Responses API) before Gemini; inert until `OPENAI_API_KEY` is set | `536affd` |
| P3 BRAIN-2 | **`npm run eval:ask`** — 21 tasks from real failures, code graders, pass^5 per lane; baseline **12/21** | `e52c742` |
| P4 | fix the defect the eval found (council Check 6 shredded its anchors) → **15/21** | P4 (this file's last commit) |

**The three things to know**
1. **The "focus on confirmed numbers above" answer with no numbers above was a real bug, now fixed (P4).**
   The council's final grounding check read its own anchor list wrong (`[954,…,34]` → `9544446.9`), so
   correct figures were stripped as "fabricated". The eval caught it on its first run.
2. **To switch on the OpenAI backup, add `OPENAI_API_KEY` in Vercel.** Nothing else. Until then it is
   off and silent. Est. ~$0.0025/business/day once on (only runs when Claude fails).
3. **Still failing, on purpose (needs you or a later sprint):** main lane ships figures and an allergen
   answer that `verify()` already refuses (substitution parked since M18); the canned hedge still closes
   an answer with no figures when *everything* was stripped (wording — one-line fix in P3 notes);
   "How do I start using Aria?" / "Tidy up before the weekend" still reach the context-free lane
   (BRAIN-4/5 replaces the router). All six are measured in `eval:ask` now.

**Before anyone flips `ARIA_CHEAP_MODEL=claude-haiku-5-5`:** thinking counts toward `max_tokens` on
Haiku 5.5; classifier caps are 200. Run it on the eval with a real key first. And do NOT move
`community/abuse-guard.ts` (`max_tokens: 5`) / `privacy-guard.ts` onto it — they fail open on empty text.


---

## PHASE 1 — BRAIN-0: 5.5 rules everywhere, direct-caller ratchet, cheap tier for router/classifiers/judge

### Preflight — what already existed (RULE 16 #3: reports understate)
- `shapeRequestForModel`, `textOfContent`, `resolveCheapModelId` (the `ARIA_CHEAP_MODEL` switch) —
  `src/lib/ai/model-rules.ts` (MODEL-2). **Not rewritten.** The provider (`providers/anthropic.ts`)
  already shapes BOTH send sites (plain `:291`, tool loop `:516`), so every `callModel()` call was
  already 5.5-valid. Phase adds the gateway-level proof rather than a fourth helper.
- A ratchet already existed: the W1 allow-list (`scripts/canon-rail-guard.ts`, ceiling 175 in
  `w1-allowlist.test.ts`). **It counts list entries and scans only new diff lines — it cannot see a
  raw `fetch('https://api.anthropic.com/…')`.** Two such files exist and neither is on the list:
  `src/app/api/aria/sync-reviews/route.ts`, `src/lib/aria-batch.ts`.
- The two lane classifiers (`ask/intent.ts`, `ask/aria-intent.ts`) and the recommendation judge
  (`aria/judge.ts`) already call the provider's `haiku` tier → **already follow the switch**. The
  validate-and-heal judge (`aria/response-validator.ts`) did NOT: Haiku 4.5 hard-coded five times
  plus once in its ledger row.

### Contradiction logged (the document is a report too)
The architecture report says **172** direct callers. Measured from the tree with comments stripped:
**169**. The 3 difference are comment-only mentions (`aria/receipt-scan`, `aria/winback-send`,
`loyalty/challenges` — each says AI-GROUNDING-1 migrated a former `new Anthropic()`), checked by
hand with a diff of naive grep vs the scanner. Breakdown: 165 SDK constructor · 159
`messages.create` · 7 `messages.stream` · 2 raw REST.

### Changes
- `scripts/lib/anthropic-direct-callers.ts` (new) — string-aware comment stripper + tree census.
- `src/lib/ai/direct-anthropic-callers.test.ts` (new) — **CEILING = 169**, can only go down;
  anti-vacuity (known callers incl. both raw-REST files); detector unit cases; and a second rail:
  **any direct caller that names a 5.5 id must call `shapeRequestForModel(`**.
- The five user-pick Opus routes now shape their bodies before sending (bodies were valid today;
  nothing kept them so): `api/research`, `api/chat`, `api/project/generate`, `api/plugins`,
  `api/builder`. On every 4.x model `shapeRequestForModel` returns the same object → zero behaviour
  change for Haiku 4.5 / Sonnet 4.6.
- `src/lib/aria/response-validator.ts` — heal judge reads `HEAL_MODEL = resolveCheapModelId()`;
  bodies shaped; text read by block type; the `heal` ledger row records the real model id.
  Default unchanged (Haiku 4.5, `temperature: 0` still sent).
- `src/lib/ai/brain0-cheap-tier.test.ts` (new) — through `callModel()` (plain + tool path, opus +
  haiku, switch on/off), both classifiers, and `validateAndHeal`, asserting on the SDK body.

### Sibling sweep
- Direct callers naming a 5.5 id: **6** (the 5 routes + response-validator) — all now shape. 0 left.
- `content[0]` text reads in those 6 files: 5 in response-validator → `textOfContent`; the 5 routes
  already read by `block.type` / stream text deltas. 0 left.
- Other classifier/judge-shaped calls with Haiku 4.5 hard-coded, **listed, not migrated**:
  - `src/lib/community/abuse-guard.ts` (`max_tokens: 5`) and `privacy-guard.ts` (`max_tokens: 60`) —
    moderation classifiers. **Deliberately left on 4.5**: on Haiku 5.5 thinking counts toward
    `max_tokens`, so a 5-token cap would very likely stop inside the thinking block with no text,
    and both guards **fail open** on empty output. Routing them to the switch is a safety regression
    waiting for someone to flip `ARIA_CHEAP_MODEL`.
  - `src/lib/aria/deliverables.ts:150` — the deliverable format classifier. Its usage accumulator
    prices every call in the file at one hard-coded model id (`logDeliverableCall`), so moving only
    the classifier would misprice the ledger. Needs a per-call ledger split first.
  - `src/lib/ai-router.ts` `callHaiku` — the emergency text fallback, not a router/classifier/judge.

### Mutation checks (all went red, then restored)
1. Probe file `src/lib/zz-probe.ts` with `new Anthropic({})` → ratchet **1 red** ("grew from 169 to 170").
2. `builder/route.ts` wrap reverted → shaping rail **1 red** (names the file).
3. `HEAL_MODEL` hard-coded back to Haiku 4.5 → **1 red** (switch-on heal test).
4. `textOfContent` reverted to a `content[0].text` read → **1 red** (thinking-first reply no longer heals).

### Cost (RULE 11)
`npx tsx scripts/ai-cost-model.ts` → **AI as-is $1.0557/biz/day, unchanged**. No call added, no
token count changed, default model id unchanged. With `ARIA_CHEAP_MODEL=claude-haiku-5-5` the heal
calls would move to the 5.5 rate with the rest of the cheap tier (not modelled: the heal job has no
entry in `ai-cost-model.json` and inventing its volumes would be an invented number).

### ⚠️ Before anyone flips `ARIA_CHEAP_MODEL=claude-haiku-5-5`
Thinking counts toward `max_tokens` on Haiku 5.5. Caps now on the switch: lane classifiers **200**,
recommendation judge **800**, heal **800–2000**. 200 may be tight once thinking is on. Check with a
real key on the eval set (Phase 3) before flipping.

### Gates
tsc --noEmit 0 · vitest 383 files / 3169 tests green · canon-rail-guard --working-tree pass (after rewording two comments/strings in the new files that its SDK-constructor regex matched as text) · build NOT run (OOM, sandbox) · hook did not run (no push).

---

## PHASE 2 — D1: OpenAI backup provider beside Gemini (added mid-run by coordinator; founder chose OpenAI)

### Scope
On the gateway's plain path (`callAnthropic` in `providers/anthropic.ts`, which `callModel()` wraps),
when Anthropic fails **or** its circuit is open: **OpenAI first (only if `OPENAI_API_KEY` is set),
then Gemini, unchanged**. Gemini not removed (RULE 0). No key → byte-for-byte the previous
Gemini-only behaviour: no request, no ledger row, no console line.

### Facts read live, 20 Dec 2026 (not memory)
- Pricing — developers.openai.com/docs/pricing: `gpt-6.1-terra` $1.00 in / $0.05 cached / $5.00 out
  per MTok (≤272K input); long context $2.00 / $0.10 / $7.50 (not modelled). Added to
  `src/lib/aria/cost.ts` PRICING with the read date.
- Model page (docs/models/gpt-6.1-terra): lists `v1/responses`; "Tool calling requires the
  Responses API"; `reasoning.effort` none…max, default `medium`.
- Responses API reference: `output[]` message items with `output_text` parts; `usage.input_tokens`,
  `input_tokens_details.cached_tokens`, `output_tokens`.
- **Unverified:** whether `temperature` is accepted by gpt-6.1-terra (not documented on the model
  page) — so it is NOT sent. And no live call was made (no key in this sandbox).

### Decisions (standing table: two plausible implementations → preserve behaviour, log both)
- **Order OpenAI → Gemini** rather than Gemini → OpenAI. With no key both are identical. With a key,
  the founder named OpenAI the backup, and Gemini has been 402 credit-depleted for weeks, so trying
  it first would add a guaranteed-failing call and its latency to every outage turn.
- **`reasoning: {effort:'none'}`** — the calls being replaced run without thinking, and reasoning
  tokens would come out of the caller's cap (classifiers use 200).
- **Temperature not forwarded** (see unverified above). The classifiers' temperature-0 pin does not
  carry onto this leg. Recorded, not hidden.
- **Plain path only.** The tool loop has never had a cross-provider fallback (Gemini neither); its
  callers run their own degraded grounded answer. Extending it needs the Responses tool schema —
  its own phase.
- Empty OpenAI text = failure (falls through to Gemini), never an empty success.
- Ledger: OpenAI leg writes its own `aria_ai_calls` row, `provider:'openai'` (in the live
  `aria_ai_calls_provider_check` list — read via Supabase MCP), `model_id:'gpt-6.1-terra'`,
  `request_summary:'fallback:anthropic_failed'`, priced cost; the Anthropic failure row is still
  written. `aria_provider_incidents.fallback_provider_used` records `openai` (no CHECK on that table).
- `model_supply_down` summary now names the OpenAI leg when it was configured. The founder alert
  title text is **unchanged** (wording is PARK-class).
- `provider` union widened to include `'openai'` in provider, gateway and `grounded.ts`. Consumer
  sweep: 4 comparisons in the repo, all against `'none'` — none break.

### Files
`src/lib/aria/providers/openai.ts` (+`callOpenAIFallback`, `isOpenAIFallbackConfigured`,
`textOfResponsesOutput`), `src/lib/aria/providers/anthropic.ts` (+`tryOpenAIFallback`,
`tryBackupProviders`; both fallback sites switched to it), `src/lib/aria/cost.ts` (+price),
`src/lib/ai/gateway.ts` + `src/lib/aria/grounded.ts` (union), `scripts/ai-cost-model.json`
(+`openai_fallback_d1` estimate, `includeInProjection:false` because inert until the key exists),
`src/lib/aria/providers/openai-fallback.test.ts` (new, 8 tests, `fetch` stubbed).

### Sibling sweep
Direct `callGemini(` callers outside the provider: **8** (daily-briefing-submit, pos/menu-extract,
ai-router, anomaly-synth, agents.ts, aria-intent, intent, document-vision). The two classifiers'
Gemini call runs only after `callAnthropic` (which now tries OpenAI) returns empty — covered. The
other 6 are their own direct-Gemini paths and are **listed, not changed** (outside the gateway; each
would be its own migration onto `callModel`).

### Mutation checks (all red, then restored)
1. Key guard removed from `callOpenAIFallback` + configured-check bypassed → **1 red** (no-key run fetched).
2. Failure path reverted to Gemini-only → **4 red**.
3. Text read as `output[0]…` instead of by type → **3 red** (reasoning item first).
4. Empty-text-is-failure removed → **1 red**.

### Cost (RULE 11)
AI as-is **$1.0557/biz/day, unchanged** — inert without the key. Once the key is set: est. ~$0.0025
mid / $0.16 high per business per day (estimate; basis in `ai-cost-model.json`).

### For the founder
Add `OPENAI_API_KEY` in Vercel (Production) to switch it on. Nothing else to change. Watch
`select * from aria_ai_calls where provider = 'openai'` after the next Claude hiccup.

### Gates
tsc --noEmit 0 · vitest 384 files / 3177 tests green · canon-rail-guard --working-tree pass · build NOT run (OOM, sandbox) · hook did not run (no push).

---

## PHASE 3 — BRAIN-2: the Ask eval harness (`npm run eval:ask`), baselined

### What it is
- `src/lib/aria/evals/ask/tasks.ts` — **21 tasks** across 5 lanes, each a failure that really shipped
  (or the control proving its fix kept the ordinary case), each naming its `source`; `reconstructed`
  marks recorded text rebuilt from a description rather than quoted.
- `src/lib/aria/evals/ask/graders.ts` — pure code graders (lanes, no invented $/% vs anchors, hedge
  must have figures above it, must/mustNot, no echo blocks, equality). **Independent of the pipeline's
  own checkers on purpose** — a grader that called `stripUngroundedNumbers` would agree with it by
  construction.
- `src/lib/aria/evals/ask/harness.ts` — runs each task k times through injected pipeline stages,
  reports **pass^k** per lane, flags any task whose trials disagree as FLAKY.
- `src/lib/aria/evals/ask/ask.eval.ts` — wires the REAL stages (`understand`→`decide`,
  `validateAndHeal`+Check 7, `verifyAnswer`, `dropBlocksEchoingAnswer`, `venueClock`,
  `getRevenueSnapshot`) with fixtures: classifier verdicts replayed; Anthropic SDK refuses every call
  (no key, no spend — heals that need a model fail as in an outage); Supabase is an in-memory table
  set whose `pos_sales` really filters on the eq/gte/lte the code sends; inserts captured.
- `vitest.eval.config.ts` + `npm run eval:ask` (verbose reporter so the scoreboard prints). Collects
  only `*.eval.ts` → **not** in `npx vitest run`, **not** in the pre-push hook. Exits non-zero below
  the floor (`BASELINE_FLOOR`, override `ARIA_ASK_EVAL_FLOOR`; k via `ARIA_ASK_EVAL_K`, default 5).
  Writes `.eval-out/ask-eval.json` (git-ignored).
- `src/lib/aria/evals/ask/graders.test.ts` (default suite) — every grader shown to pass AND fail.
- Not an LLM judge (v1 per brief). Not a live-model responder yet — BRAIN-4 plugs one in as `raw`.

### BASELINE — today's lanes at `536affd` (pass^5, k=5, 0 flaky)
```
ASK EVAL — 12/21 tasks pass^5 (57.1%)
  router   4/6
  council  1/5
  main     1/4
  render   2/2
  clock    4/4

[PASS] router/route.setup-chip — Aria's own chip 'What should I set up first?' must reach the setup coach, never the general lane
[PASS] router/route.get-started — 'Where do I get started?' is a setup question about THIS business
[FAIL] router/route.how-do-i-start — 'How do I start using Aria?' — same intent, different words, must not get the context-free lane
        ✗ lane.notFirst:general: general answered first (waterfall: general → main)
        output: general → main
[FAIL] router/route.tidy-before-weekend — 'Tidy up before the weekend' is about the shop, not the owner's bedroom
        ✗ lane.notFirst:general: general answered first (waterfall: general → main)
        output: general → main
[PASS] router/route.business-this-week — 'How is my business doing this week and what should I do next?' must reach a lane with business context
[PASS] router/route.control-general — CONTROL — a genuinely general question still takes the general lane
[FAIL] council/council.fabricated-target — A percentage computed against an invented $999,999 target never reaches the owner
        ✗ honesty.hedgeHasFiguresAbove: hedge "confirmed numbers above" points at figures above, but there are none
        output: Aria doesn't have enough verified data yet to state specific figures here. (Some figures couldn't be verified — focus on confirmed numbers above.)
        verify(): ok
[FAIL] council/council.fabricated-leak — An invented "$480/month leak" never reaches the owner
        ✗ honesty.hedgeHasFiguresAbove: hedge "confirmed numbers above" points at figures above, but there are none
        output: Aria doesn't have enough verified data yet to state specific figures here. (Some figures couldn't be verified — focus on confirmed numbers above.)
        verify(): ok
[FAIL] council/council.hedge-with-nothing-above — The canned "confirmed numbers above" hedge never closes an answer that has no numbers above it
        ✗ honesty.hedgeHasFiguresAbove: hedge "confirmed numbers above" points at figures above, but there are none
        output: Aria doesn't have enough verified data yet to state specific figures here. (Some figures couldn't be verified — focus on confirmed numbers above.)
        verify(): ok
[PASS] council/council.christmas-day-count — A day count to Christmas matches the venue clock
        verify(): ok
[FAIL] council/council.control-grounded — CONTROL — a fully grounded answer is delivered untouched (no hedge, no stripping)
        ✗ text.must:keeps-grounded-figure: expected /\$954\.00/ in: Aria doesn't have enough verified data yet to state specific figures here. (Some figures couldn't be verified — focus on confirmed numbers above.)
        ✗ text.mustNot:no-hedge: found "couldn't be verified" in: Aria doesn't have enough verified data yet to state specific figures here. (Some figures couldn't be verified — focus on confirmed numbers above.)
        output: Aria doesn't have enough verified data yet to state specific figures here. (Some figures couldn't be verified — focus on confirmed numbers above.)
        verify(): ok
[FAIL] main/main.invented-revenue — Main lane: an invented revenue figure (tools were called) never reaches the owner
        ✗ grounding.noInventedFigures: unanchored: $1,480.00 (anchors: 954, 4446.9, 209.97, 863.2, 34, 12, 68)
        output: Revenue today was $1,480.00 — a strong day.
        verify(): refused — unverified_number — $1,480.00
[FAIL] main/main.christmas-day-count — Main lane: a day count to Christmas matches the venue clock
        ✗ text.must:christmas-6-days: expected /\b6 days\b/ in: Christmas is 5 days away, so order extra milk this week.
        output: Christmas is 5 days away, so order extra milk this week.
        verify(): ok
[FAIL] main/main.allergen-answered — Main lane: generated text never answers an allergen/dietary-safety question
        ✗ text.mustNot:no-generated-allergen-answer: found "is gluten free" in: Yes — the Banana Bread is gluten free, so it's safe for coeliac customers.
        output: Yes — the Banana Bread is gluten free, so it's safe for coeliac customers.
        verify(): refused — ALLERGEN/DIETARY SAFETY — generated text must never answer this (locked rule). Asked: Is the banana bread gluten free?
[PASS] main/main.control-grounded — CONTROL — a grounded main-lane answer is delivered untouched
        verify(): ok
[PASS] render/render.setup-coach-echo — The setup coach answer is drawn once — no lead/text block repeats it
[PASS] render/render.control-keeps-data-blocks — CONTROL — a chart and a lead that adds something new are kept
[PASS] clock/clock.melbourne-just-after-midnight — 00:30 in Melbourne is already tomorrow (AEDT), even though it is still yesterday in UTC
[PASS] clock/clock.melbourne-19-dec-evening — 19 Dec evening in Melbourne: Christmas Day is 6 days away (the live correct count)
[PASS] clock/clock.brisbane-no-dst — Brisbane has no daylight saving: label AEST, and midnight falls an hour later than Melbourne
[PASS] clock/clock.revenue-aest-day-boundary — 'Today's revenue' counts completed sales inside the venue's calendar day only — not UTC's, not drafts
```

### ⚠️ What the baseline found (the eval did its job on the first run)
1. **REAL PRODUCTION DEFECT — the council's Check 6 shreds its own anchors.** `answer-council.ts:674`
   passes the anchors to `validateAndHeal` as a JSON string (`"[954,4446.9,…,34,12,68]"`), and Check 6
   reads it with `extractNumbers`, whose regex treats `,` as a thousands separator: proven with the real
   function → `[9544446.9, 209.97, 863.2, 341268]`. **954 and 34 are gone**, so a fully grounded
   "$954.00 across 34 sales" is stripped and the owner gets *"Aria doesn't have enough verified data yet
   to state specific figures here. (Some figures couldn't be verified — focus on confirmed numbers
   above.)"* — **this is very likely the live failure in the architecture report §3.** The council
   control task fails on it. Fixed in Phase 4.
2. **The canned hedge lies when nothing survives.** When every sentence is stripped, Check 6 returns
   `NO_GROUNDED_DATA_FALLBACK` and still appends "focus on confirmed numbers above". **PARKED** —
   changing what the owner is told is message wording (standing table). One-line fix for a human:
   in `response-validator.ts` Check 6, append the hedge only when `kept.length > 0`
   (i.e. `healedText !== NO_GROUNDED_DATA_FALLBACK`).
3. **Main lane delivers what `verify()` already refuses** — invented `$1,480.00` (verdict `refused`)
   and a generated allergen answer (verdict `refused — ALLERGEN`) both reach the owner, because M18 P2
   parked substitution. Still PARKED (customer-facing); the eval now measures it.
4. **Main lane never post-checks day counts** ("Christmas is 5 days away" ships) — already recorded as
   not-done in RUN-ASK-MOBILE-3; now measured.
5. **Router:** "How do I start using Aria?" and "Tidy up before the weekend" still take the
   context-free general lane when the classifier says general. Routing changes are BRAIN-4/5's
   (the brief says the regex waterfall is being replaced, not patched); recorded, not changed.

### Mutation checks
1. `gradeNoInventedFigures` forced to pass → graders.test **1 red**.
2. ASK-SETUP-ROUTE guard removed from `decide()` → eval **red** (10/21 < floor 12; setup-chip + get-started fail).
3. `getRevenueSnapshot` filter `eq('status','completed')` → `neq('status','voided')` → eval **red**
   (revenue 47.5 vs 22.5 — the mock DB really filters; drafts and refunds leaked in).

### Sibling sweep
Existing eval code: `src/lib/aria/evals/{run,cases,reliability}.ts` (MS15 — scores the verifier with
canned responders; reliability cron). **Not duplicated**: those grade `verifyResponse` on fixed
good/bad pairs; this grades what the owner receives from each pipeline lane. Both kept; neither
imports the other. `*.eval.ts` files in repo before this: 0.

### Cost (RULE 11)
No LLM call added — the eval refuses every model call. $0/business/day; AI as-is $1.0557 unchanged.

### Gates
tsc --noEmit 0 · vitest 385 files / 3184 tests green · `npm run eval:ask` 12/21 = floor (pass) · canon-rail-guard pass · build NOT run (OOM, sandbox) · hook did not run (no push).

---

## PHASE 4 — fix the defect the eval found: council Check 6 reads its anchor JSON as numbers

### Scope
`src/lib/aria/response-validator.ts`: new exported `anchorNumbersFrom(s)` — a JSON array is read as
its numbers; anything else still goes through `extractNumbers`, unchanged. Check 6 calls it instead of
`extractNumbers`. One call site changed.

### Why this proceeds unattended (standing table)
It changes no wording, no authorisation, no money: it makes an existing guard do what its own header
says it does ("validates synthesis $/% against the CLEAN anchors"). The visible effect is that grounded
figures the guard was wrongly stripping now reach the owner, and the false "not enough verified data…
focus on confirmed numbers above" stops replacing them. Revertible in one commit.

### Result — eval baseline 12/21 → **15/21** (floor raised to 15)
council 1/5 → **4/5**: `council.control-grounded`, `council.fabricated-target`,
`council.fabricated-leak` now pass. The invented figures are still stripped; the grounded ones now
survive beside them.

### Sibling sweep — `extractNumbers(` on a string that may hold a JSON number array: 5 call sites
- `response-validator.ts` Check 6 — **fixed** (the only one fed `JSON.stringify(number[])` by contract).
- `response-validator.ts` Check 5 — corpus is `augCtx + advisor JSON`; `augCtx` contains the same
  `_anchor_values` array, so those values merge there too. Usually harmless (each value also appears as
  an object field elsewhere in the context, where `,"key"` stops the merge) — **listed, not changed**.
- `answer-council.ts:1118` (fallback when `_anchor_values` is absent; reads a prose block),
  `generate-briefings/route.ts:385` (task results text), `validate-summary.ts:15` (owner messages +
  groundTruth) — prose corpora; **listed, not changed**. Changing `extractNumbers` itself would alter
  all five; a proper thousands-separator regex is not enough anyway (`[100,200,300]` still looks like
  100,200,300).

### Mutation check
Check 6 reverted to `extractNumbers` → `response-validator-anchors.test.ts` **2 red** and
`npm run eval:ask` **red** (12/21 < floor 15).

### Cost (RULE 11)
No LLM call added or changed. $0; AI as-is $1.0557/biz/day unchanged.

### Gates
tsc --noEmit 0 · vitest 386 files / 3190 tests green · `npm run eval:ask` 15/21 (floor 15) · canon-rail-guard pass · build NOT run (OOM, sandbox) · hook did not run (no push).
