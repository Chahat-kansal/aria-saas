# RUN — ASK-LATENCY-1 (19 Dec 2026)

## SUMMARY — read this first

**4 commits, 1 item skipped as already done, 0 parked. Local only — NOT pushed.**

| item | result |
|---|---|
| 1 pre-lane overlap | spend-gate reads together (were 1.1–3.1 s serial); anchor set prefetched beside the classifiers. Classifiers were ALREADY parallel; "skip the second" declined (changes routing — M19). |
| 2 context build | getBusinessContext ~11 serial rounds → ~3; council lane starts context + 18 anchors + history + notice at once; computeHealthSignals once per turn (was twice); council reads start before its cache check. |
| 3 progress stream | council lane now sends `reading → weighing → writing` stage frames with owner words, from the moment the lane starts. Additive. Synthesis text NOT streamed (it is JSON, and its numbers are grounding-stripped after). |
| 4 setup stage | 0-sale business + overview question → deterministic setup coach, $0, no council. **This is the founder's test business** — its ~42 s turn becomes a few seconds. |
| 5 memory extraction | **already off the response path** on both lanes (fire-and-forget). Skipped. |

**The three things to know:**
1. **The real cause under the 12 s is geography.** The function runs in **cle1 (Cleveland)**; the
   database is in **ap-southeast-2 (Sydney)**. Every sequential read crosses the Pacific. This sprint
   removes most of the *sequential* reads; moving the function region to `syd1` (Vercel project
   setting or `vercel.json` `"regions"`) would cut every remaining DB round trip and add ~one trip to
   each Anthropic call. NOT changed here — it is an infra decision for every function, not this route.
2. **The live surface (AX) will not SHOW the new progress words until `useAriaStream.ts` passes the
   label** — that file is the UI worker's. The frames already arrive and already keep its 45 s stall
   watchdog alive (a ~42 s token-less council turn was running within seconds of tripping it).
3. **Not measured live yet.** All before-numbers are from production logs; all after-numbers are
   code-level (order-of-events tests, fake round trips). Expected trading-business council turn:
   ~37–42 s → roughly advisors + synthesis (~20 s) + a few seconds of reads. Re-measure with the same
   question after deploy: Vercel log `[ask-aria] turn` → `stage_ms`.

**Gates:** tsc 0 · vitest green on every commit (final 3104/3104) · canon rail pass · one-exit guard
pass · eslint clean. **`npm run build` NOT run to completion here** — the build worker was SIGKILLed
for memory in this shared sandbox (not a compile error; tsc is 0). Pre-push hook not run (no push).

---

Ask Aria took ~40 s for "How is my business doing this week and what should I do next?". Goal: cut
time-to-first-useful-text and total time without the re-architecture (no new providers, no DDL, no
model change).

## BEFORE — measured, not assumed

Vercel runtime log `[ask-aria] turn` (project aria-saas-fot6, production) for the two turns of that
question on 19 Dec, plus `aria_ai_calls` for the same minutes:

| stage | 18:46 turn | 20:00 turn | what is in it |
|---|---|---|---|
| `admit_pre` | 214 ms | 215 ms | per-user Redis limit |
| `admit_spend` | 1,059 ms | **3,060 ms** | 4 DB reads, one after another |
| `understand` | 2,114 ms | 2,726 ms | the 2 Haiku classifiers — **already in one `Promise.all`** (1.3–1.8 s each) |
| `act` (council) | 33,375 ms | 35,860 ms | anchors → context → 4 advisors → synthesis → heal → save |
| total (server) | 36,770 ms | 41,868 ms | |

Inside `act` for the 20:00 turn (`aria_ai_calls` timestamps): classifiers done 19:59:30.2 →
`health_signals`/`goal_context` logged 19:59:41.7 (**11.5 s of DB reads before any advisor**) →
advisors 19:59:43.3–54.7 (slowest 11.4 s) → synthesis 8.7 s → heal + save ~2.8 s.

**The finding under the 12 s:** the function runs in **`cle1` (Cleveland)**, the database is in
**`ap-southeast-2` (Sydney)** — every sequential query is a trans-Pacific round trip. The 12 s is
mostly *sequential* reads, each paying that trip: `getBusinessContext` alone awaited ~15 blocks one
after another (tz → sale ids → 22 reads → weather → house rules → loyalty → gift cards → owner
pattern → customer pattern → labour → training → finance → returns → online ×2 → seo), and the
council lane then awaited `[context, facts]` → 18 anchor reads → history → notice → epoch → cache →
5 reads (computeHealthSignals a SECOND time) → skills, all in series.

**The ~13 s "unlogged" remainder is not memory extraction.** Memory extraction is already
fire-and-forget on both lanes (`.catch(() => {})`, not awaited). Server total vs on-screen is auth
(`withBusinessContext`) + cold start + network + render; the classic page also never kicked its stall
watchdog on `stage` frames (see item 3).

---

## Item 1 — overlap the pre-lane reads with each other and with the classifiers

- **files:** `src/lib/aria/ask/pipeline/run-turn.ts`, `src/lib/aria/ask/pipeline/admission.ts`,
  `src/lib/aria/ask/pipeline/latency.test.ts` (new)
- **change:** `admitSpend` starts its reads together (plan tier+today's spend, per-minute count,
  today's ledger) and still judges them in route.ts order — first refusal wins, a rejection surfaces
  where it did. `runTurn` starts `loadAnchorSet` beside the two classifiers when the message matches
  the council/multi-domain predictor (`STRATEGIC_QUESTION_RE || MULTI_DOMAIN_TRIGGERS`); `act()` uses
  that in-flight promise as its memo, so it is still one load per turn.
- **classifiers:** already parallel (`Promise.all` in `understand()`). "Skip the second when the first
  is confident" was **declined**: `decide()` ORs the two vocabularies, so dropping one changes which
  lane answers — that is M19's measured replacement, not a latency tweak.
- **general-lane rule kept:** `ground.test.ts` asserts the general lane runs zero anchor queries; the
  prefetch is gated so that still holds (and a new test pins it).
- **expected saving:** `admit_spend` 1–3 s → ~one round trip; anchor reads (~one round) hidden behind
  the ~1.5–2.7 s classifier window.
- **tests:** latency.test.ts — order-of-events (not stopwatch): anchors start and finish before the
  classifiers return; one load on council→main fall-through; a rejected prefetch still reaches the
  lane; all three spend reads in flight before the first finishes; first gate still wins; a
  non-strategic message starts no anchor read.
- **mutation checks:** prefetch removed → 1 red. `checkCostCeiling` back to sequential → 1 red.
- **gates:** tsc 0 · vitest 3070/3070 · canon rail pass · one-exit guard pass · eslint clean
- **RULE 11:** no LLM call added or changed.

## Item 2 — the ~12 s context build: start every independent read at once

- **files:** `src/lib/aria/get-business-context.ts`, `src/lib/aria/ask/strategies/answer-council.ts`,
  `src/lib/aria/answer-council.ts`; tests `src/lib/aria/get-business-context.latency.test.ts`,
  `src/lib/aria/ask/strategies/council-latency.test.ts`, `src/lib/aria/answer-council.latency.test.ts` (new)
- **getBusinessContext:** the ten object-literal sections (loyalty, gift cards, owner/customer
  pattern, labour, training, finance, returns, online ordering, seo) + house rules are started
  before the main 22-read block and awaited in the same key order (JSON unchanged); the sale-id read
  is chained into its `pos_sale_items` entry instead of awaited while the array was being built
  (which held all 22 reads back); weather (external OpenWeather call) starts the moment the business
  row lands. Same defaults on a failed row read ('retail', 'Melbourne'). Measured with a 15 ms fake
  round trip: **~11 sequential rounds → ~3** (161–174 ms → 36–49 ms); at the live cle1→Sydney round
  trip that is the bulk of the 11.5 s.
- **council lane:** `[context, facts]`, the eighteen ground-truth reads, conversation history and
  the notice now start together; each is awaited where its value was used. The reads keep their own
  `.catch()` and still report into `anchorsDegraded`. The hoisted setup sits inside the lane's outer
  `try`, so a throw there still declines to `main` exactly as before.
- **computeHealthSignals once per turn:** the lane passes its value into `runAriaCouncil(…, { healthSignals })`;
  null/absent recomputes (briefing, weekly report, customer summary, pending-action callers unchanged).
- **runAriaCouncil:** the five context reads + the skills read start before the epoch → cache check
  instead of after it. On a cache hit they are unused (read-only — checked: `recallMemories`,
  `assessDataQuality`, `fetchRecentSummaries`, `getRecentLearningContext` write nothing).
- **no snapshot cache added:** preflight found the existing short-TTL caches (timezone 10 min,
  lifecycle 5 min, `council_cache` keyed on the data epoch, owner/customer pattern 24 h in
  `aria_signal_cache`) — no per-business context snapshot cache exists, and adding one is a staleness
  decision on figures the owner reads, so it is NOT added here.
- **tests:** peak in-flight reads ≥ 35 (was 21); JSON keeps every section key in order, house rules
  and weather intact; ground-truth reads start before the context returns; health signals computed
  once and handed over; a failed computation passes null so the council computes its own; context
  reads start before the cache read ends; a cache hit still returns the cached answer.
- **mutation checks:** original getBusinessContext → 1 red (peak 21). Ground-truth reads made lazy →
  1 red. Health value not passed → 2 red. Lib always recomputes → 1 red. Pre-brain reads made lazy → 1 red.
- **gates:** tsc 0 · vitest 3092/3092 · canon rail pass · one-exit guard pass · eslint clean
- **RULE 11:** no LLM call added or changed (fewer reads, same prompts).

## Item 3 — progress to the client while the council works

- **files:** `src/app/api/aria/ask/route.ts`, `src/lib/aria/ask/pipeline/run-turn.ts` (optional
  `onStage` on the envelope/input), `src/lib/aria/ask/strategies/answer-council.ts`,
  `src/lib/aria/answer-council.ts` (`pre.onStage`), `src/lib/aria/ask-sse.ts` (label passed as an
  optional 2nd argument), `src/app/dashboard/ask-aria/classic/page.tsx`; tests
  `src/app/api/aria/ask/stage-frames.test.ts`, `src/lib/aria/ask-sse.latency.test.ts` (new),
  `council-latency.test.ts` (+1); `src/lib/aria/stop-generating.test.ts` (regex updated, see below).
- **preflight — how the main lane streams:** the route already writes `stage` (`thinking`) then
  `token` deltas then `done`. Only `main` ever emits tokens; the council emits nothing until `done`.
- **change:** the council lane now emits three steps — `reading` "Looking at your sales, stock and
  staff…" (immediately), `weighing` "Weighing it up from four angles…" (as the advisors start),
  `writing` "Writing your answer…" (as the synthesis call starts). Same `stage` event type; `label`
  is a new optional field.
- **consumer test (cached PWA / old bundles):** both in-repo readers go through `readAriaSse`, which
  reads `type` and ignores unknown fields; the AX hook's `onStage` ignores its argument and sets
  'thinking'; the classic page passed no `onStage` at all. Additive only — no field removed, renamed
  or widened. An old bundle sees three extra `stage` frames and treats each as a watchdog kick.
- **found on the way — the stall watchdog:** `STREAM_STALL_MS` is 45 s. The classic page kicked it
  only on `token` frames, and the AX hook only on `stage`/`token` — a ~42 s token-less council turn
  ran within seconds of being aborted as "stalled". Every new stage frame resets it; the classic page
  now kicks on stage frames and shows the label in place of "Thinking…".
- **NOT done — streaming the synthesis text:** the synthesis returns JSON (`Return ONLY valid JSON`),
  and its numbers are then stripped by `stripUngroundedNumbers` and healed by `validateAndHeal`.
  Streaming its tokens would show the owner raw JSON, and figures GROUNDING-TEETH removes a moment
  later. That needs the synthesis to write prose first and be verified per sentence — the BRAIN-4
  work, not a quick win.
- **NOT done — the live AX surface shows the label:** `useAriaStream.ts` is in
  `src/components/ask-aria-ax/` (the other worker's domain). The frames arrive and kick its
  watchdog; to show the words it needs `onStage: (_s, label) => { kick(); setStage('thinking'); if (label) setStatus(label) }`.
- **test changed, not deleted:** `stop-generating.test.ts` matched the literal text `}, req.signal)`.
  The call is now `}, req.signal, (stage…`; the regex is `/\}, req\.signal[,)]/` and the mutation
  probe replaces `}, req.signal,` — same assertion (the request's signal is handed on), new text.
- **mutation checks:** route drops `onStage` → 1 red. `readAriaSse` drops the label → 1 red.
  Council lane stops emitting `reading` → 1 red.
- **gates:** tsc 0 · vitest 3099/3099 · canon rail pass · one-exit guard pass · eslint clean (2
  pre-existing warnings in classic/page.tsx, untouched lines)
- **RULE 11:** no LLM call added or changed.

## Item 4 — a setup-stage business gets the setup coach, not the council

- **files:** `src/lib/aria/ask/strategies/answer-council.ts` (`SETUP_OVERVIEW_RE`, `setupCoachAnswer`,
  the early exit), `council-latency.test.ts` (+5)
- **the measured case:** the founder's test business ("My Business", `324375ca…`) has **0 completed
  sales** — `business_lifecycle.stage = 'setup'`. Its 20:00 turn still ran ~12 s of reads, four Haiku
  advisors and a Haiku synthesis (~42 s) to say there is no trading yet.
- **change:** for an OVERVIEW question (`SETUP_OVERVIEW_RE`: "how is my business/week…", "how am I
  doing/tracking", "what should I do", "where do I start", "next steps", "analyse my business",
  "business/weekly review/overview/health", "health check") the lane reads the cached lifecycle
  (`getBusinessLifecycle`, 5-min cache, 8 parallel counts) and, if `stage === 'setup'`, answers
  deterministically: the Daily Brief's existing `setupCoachBriefing()` sentence + each missing step
  with its real page (markdown list in `response`; `lead` + up to 3 `action_card`s + a `text` tail in
  `blocks`). No model call, `cost_usd_cents: 0`, `served_by: 'setup_coach'`, conversation saved,
  one `aria_ai_calls` row (`council_setup_coach`, role/provider `other`).
- **not widened:** any other strategic question from a setup business ("should I raise my coffee
  prices?") still goes to the council, unchanged; 'early' and 'trading' are unchanged; a failed
  lifecycle read falls through to the council (never a guessed stage).
- **rendered output checked (VERIFICATION STANDARD):** ran the real `setupCoachAnswer` →
  `makeTurnResult` → `verifyAnswer` → `render` on the real `buildSetupSteps` output: verdict `ok`
  with and without a `0` anchor; JSON body has the sentence, six linked steps, no `undefined`/`null`/
  sentinels. NOT checked in a browser — whether the AX renderer draws `action_card` buttons is the
  UI worker's surface; the `response` text carries every link either way.
- **expected:** that turn goes from ~42 s to classifiers (~1.5–2.7 s) + admission + one lifecycle
  round trip — a few seconds, and no advisor spend.
- **mutation check:** stage test forced false → 1 red.
- **gates:** tsc 0 · vitest 3104/3104 · canon rail pass · one-exit guard pass · eslint clean
- **RULE 11:** removes calls, adds none. Setup-stage overview turn: 5 Haiku calls → 0 (from the
  20:00 turn's tokens: 4 advisors ≈ 18.6k in / 2.8k out + synthesis 10.6k in / 0.9k out ≈ **$0.048
  saved per such turn**). `scripts/ai-cost-model.json` models a TRADING business, which this does not
  touch: `npx tsx scripts/ai-cost-model.ts` → AI as-is **$1.0557/biz/day** (unchanged).

## Item 5 — memory extraction off the response path: ALREADY DONE, skipped

`extractAndStoreMemories(...)` and `summariseConversation(...)` are fire-and-forget on both lanes
(`strategies/answer-council.ts`, `strategies/main.ts`: `.catch(() => {})`, never awaited). The
`memory_extractor` row at 18:47:26 landed 28 s AFTER the turn's router row (18:46:58) — it was not on
the path. **Finding, not fixed:** because it is not wrapped in `waitUntil` (`@vercel/functions`,
already used in main.ts and background-task.ts), the platform may freeze the function after the
response and run it late or not at all; that is a reliability question (memories lost), not latency.
