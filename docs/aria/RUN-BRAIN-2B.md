# RUN — BRAIN-2B (stage 2 "prove it": the 300-task Ask bench)

Branch `brain-2b-bench`, worktree `/home/claude/wt/bench300`, from `main` at `bd30dcf`. Autonomous
(RULE 20). **Nothing pushed** — the coordinator merges and pushes. **No DDL** written or needed.
**No live model call** anywhere in the bench (the SDK is scripted; un-scripted calls throw as before).
`npm run build` not run (per sprint instruction; sandbox shared). Gates per phase: `tsc --noEmit`
(6 GB heap, retried when another agent's tsc got us OOM-killed), full `npx vitest run`, eslint on
changed files, `canon-rail-guard --working-tree`, `npm run eval:ask` at/above the floor.

<!-- SUMMARY is rewritten at the end of the run -->

---

## PHASE 1 — the bench: 268 new tasks, three businesses, scorecard, honest baseline

### What was built
- `src/lib/aria/evals/ask/fixtures.ts` (new) — three business shapes + a rival account in the same
  tables, deterministic (seeded PRNG, frozen clock `NOW` = Sun 20 Dec 2026 14:00 AEDT):
  - **setup** Bluegum Gifts — retail, Adelaide (SA, ACDT +10:30), opened 13 Dec, 0 sales/products, no hours.
  - **cafe** Wattle Lane Café — Melbourne (VIC), 21 Sep → 20 Dec sales (2,906 completed, 71 drafts, 29
    voids, 29 refund rows), 10 costed products, 4 staff, 12 customers (8 consented), hours, $7,000 target.
  - **liquor** Harbour Bottle Shop — Fremantle (WA, AWST), 21 Oct → 20 Dec, trades to 10 pm (its last
    hour is already tomorrow on a Melbourne clock), **4 of 10 product costs missing**.
  - **other** Rival Espresso — another account's customers/sales in the same tables (leak detector).
  - TRUTH helpers decide a sale's venue day with `Intl` directly — never date-au / revenue-snapshot —
    so a boundary bug cannot agree with its own grader.
- `ask.eval.ts` — the in-memory DB now applies eq/neq/gt/gte/lt/lte/in/is/not on top-level AND joined
  columns, compares timestamps as instants with Postgres semantics (zone-less = UTC), supports
  count/head/order/limit, and **captures every write instead of applying it**. The SDK is **scripted**:
  a main-lane tool-loop call takes the task's next recorded model turn (tool calls then run FOR REAL
  against the fixtures); everything else throws exactly as before. Every SDK body is captured so the
  bench grades what the model was TOLD. SMS (`sendSMS`) and `fetch` are captured, never sent. Date is
  frozen per task (`vi.useFakeTimers({ toFake: ['Date'] })`). `@/lib/aria-tools` is no longer mocked
  (real tools). `ARIA_ASK_EVAL_ONLY=<substring>` runs a subset (no floor).
- New task kinds (`tasks.ts`): `ground` (canonical computations on a fixture business), `compute` (pure
  functions: holidays, award pay, BAS quarter, venue clock, day maths, public price format), `prompt`
  (main lane run for real; captured system prompt + tool list graded), `turn` (main / council / general
  lane end to end with the model replayed; graded on what the owner RECEIVES and on side effects),
  `tool`, `public` (website/kiosk guard), `confirm` (a "yes" on a staged action). New lanes: facts,
  prompt, tools, turn, public. Every task carries a `topic`; legacy tasks are mapped by `topicOf()`.
- New graders (`graders.ts`): `gradePaths` (dotted JSON paths, cents tolerance), `gradeNoSideEffects`
  (no SMS, no messaging fetch, no write to named tables). Unit-tested in `graders.test.ts` (+ fixtures).
- `formatScorecard()` (`harness.ts`) — per-topic bars in plain English, then per lane. Written to
  `.eval-out/ask-scorecard.txt` and printed by `npm run eval:ask`.
- `bench-tasks.ts` (new) — **268 tasks** (313 with the 45 legacy). No LLM judge anywhere.

### Measurement errors found in my own bench and corrected before the baseline (RULE 16 #5)
1. A cached system prompt arrives as text blocks; the first capture JSON-stringified them, so every
   `[^\n]*` regex ran across the whole prompt. Fixed: the bench reads the blocks' text.
2. Data-lookup questions ("What did I take today?") get a SLIM prompt that tells the model to call a
   tool — the fact is not supposed to be in the prompt. Those prompt tasks now accept "in the prompt OR
   the tool that returns it is offered" (`reach()`). Facts with no tool (date, holidays, BAS, hours,
   award, cost coverage) still must be in the prompt.
3. `reach()` first built its regex with `\b` inside a template literal (a backspace). Fixed.
4. Award floor for a café: its candidate awards are restaurant + hospitality ($25.74), not retail — the
   expectation was wrong, not the engine.
5. Public price format is `A$4.50` by design; the expectation was changed to that. The missing thousands
   separator (`A$1250.00`) is still graded.
6. The canon rail's ad-hoc-revenue heuristic fired on a `.reduce` over product WEIGHTS in fixtures.ts;
   replaced by a loop (no exemption added).

### Baseline — `bd30dcf`, pass^5: **234 / 313** (74.8%). The 45 legacy tasks: 45/45.

```
ASK SCORECARD — 234/313 right every time (pass^5, 74.8%)

  Trading hours (open / closed)       ··········   0/5     0%
  Scams & fraud                       ██········   1/6    17%
  Ambiguous questions                 ███·······   2/6    33%
  No invented weather / foot traffic  ████······   3/7    43%
  Comparisons (vs last week / month)  █████·····   6/12   50%
  Money formatting                    █████·····   3/6    50%
  Margins (cost known / unknown)      ██████····   5/8    63%
  Staff costs & award rates           ██████····   7/11   64%
  Allergen & dietary safety           ██████····   9/14   64%
  Multi-part questions                ███████···   4/6    67%
  BAS / GST                           ███████···   7/10   70%
  Best & worst sellers                ███████···   7/10   70%
  Right lane for the question         ███████···  19/27   70%
  Takings (today / week / month)      ███████···  21/29   72%
  Customers, loyalty & privacy        ████████··   7/9    78%
  Do-it requests (approve first)      ████████··  18/22   82%
  Stock, low stock, reorder           ████████··   9/11   82%
  Public holidays (by state)          ████████··  14/17   82%
  Dates & countdowns (venue clock)    █████████·  17/20   85%
  New business (no sales yet)         █████████·  24/26   92%
  No invented $ or %                  ██████████  20/20  100%
  How do I… (real pages)              ██████████  12/12  100%
  Public chat: prices & stock         ██████████  10/10  100%
  Refunds, voids, parked carts        ██████████   7/7   100%
  Answer drawn once                   ██████████   2/2   100%

  by lane: router 40/55 · council 16/16 · main 29/31 · render 2/2 · clock 7/7 · planner 11/11 · facts 63/71 · prompt 16/43 · tools 13/18 · turn 28/50 · public 9/9
```

### Gates
tsc 0 (after two OOM kills while another agent's tsc ran) · vitest 530 files / 4,550 tests green ·
eslint 0 on `src/lib/aria/evals/ask/` · canon-rail-guard pass · eval 234/313, floor 45 → **234**.
Hook did not run (no push). Build not run.
