# RUN — BRAIN-SUBSTRATE-A (BRAIN-0 minus D1 · D1 OpenAI backup · BRAIN-2 eval harness)

Branch `brain-substrate-a`, worktree `/home/claude/wt/brain-a`, from `origin/main` at `ea766c4`.
Run autonomously under RULE 20. **Nothing pushed from this run** — the coordinator merges and pushes
(RULE 21's one push happens there). No DDL applied, none needed so far.

**`npm run build` was NOT run in any phase** — it OOMs in this 8 GB sandbox (shared with parallel
agents). The coordinator builds on Vercel. Gates run per phase: `tsc --noEmit` (6 GB heap), full
`vitest run`, `canon-rail-guard --working-tree`.

<!-- SUMMARY (filled at the end of the run) -->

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
