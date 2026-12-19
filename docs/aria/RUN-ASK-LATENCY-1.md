# RUN — ASK-LATENCY-1 (19 Dec 2026)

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
