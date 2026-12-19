# RUN — ASK-SETUP-FIX (19 Dec 2026)

Two bugs in the setup-coach answer (ASK-LATENCY-1 phase 4, `cbd78ab`) seen live on www.ariaos.site
for "How is my business doing this week and what should I do next?" on a setup-stage business.
Ad-hoc, local commits only — **not pushed** (instruction: commit locally, never push).

## Summary

| bug | status | commit |
|---|---|---|
| 1 — answer rendered twice, raw `[label](/href)` | fixed | see Bug 1 |
| 2 — "$0" flagged "not traced to your records" | fixed | see Bug 2 |

Three things to know:
1. The duplicate came from the **blocks** the setup coach sent beside its markdown response: a
   `lead` (same paragraph), `action_card`s (no case in `components/dashboard/BlockRenderer.tsx`, so
   they fell through to bare titles) and a `text` block holding raw markdown links. Every Ask surface
   draws response markdown AND blocks.
2. Three more lanes build `[{ type: 'lead', content: <their own response> }]` (council no-data,
   council fallback when no blocks survive, pending-action execution). They duplicated the answer on
   `/ax` the same way. Fixed on the client (echo filter), server payloads untouched (cached-PWA rule).
3. `npm run build` could not complete in this environment (worker SIGKILLed, out of memory — same as
   ASK-LATENCY-1). `tsc` 0, full vitest green, eslint 0 errors stand in for it; build is unverified.

## Bug 1 — the answer appears twice

**Cause.** `setupCoachAnswer()` returned `response` (markdown: lead + numbered linked list) and
`blocks` = lead + up to 3 `action_card` + a `text` block of `[label](href) — why` for steps 4+.
`AskAriaTransition.tsx` renders `<AnswerMarkdown text>` then every block through the dashboard
`BlockRenderer`: lead → the paragraph again; `action_card` → fallback → title only; `text` → raw lines.

**Changes**
- `src/lib/aria/ask/strategies/answer-council.ts` — `setupCoachAnswer` returns `blocks: []`. The
  links were never only in the blocks: the markdown list carries every step's real page.
- `src/lib/aria/block-content.ts` — `isAnswerEcho` / `dropBlocksEchoingAnswer`: a `lead`/`text`
  block whose every non-empty line (reduced to plain words) is already in the answer is not drawn.
  Any line that adds something keeps the whole block; other block types are never judged.
- `src/components/ask-aria-ax/AskAriaTransition.tsx`, `src/app/dashboard/ask-aria/classic/page.tsx`
  — draw `dropBlocksEchoingAnswer(blocks, answerText)`.
- `src/lib/aria/markdown-lite.ts` — `stripMarkdownToPlainText` now strips link/image syntax to its
  words, and `_italic_` only at word edges (snake_case no longer mangled); new
  `markdownToPlainLines` (same contract, keeps line breaks, drops list markers).
- `src/components/dashboard/BlockRenderer.tsx` (lead, text, fallback, error fallback) and
  `src/components/aria/BlockRenderer.tsx` (lead, text) — plain-text blocks go through
  `markdownToPlainLines`, so no block can print `[x](/y)` again.

**Sibling sweep**
- `type: 'lead', content: <response>` echo builders: 4 (setup coach — fixed at source; council
  no-data `answer-council.ts` ~312; council fallback ~679; `pending-action.ts` ~190 — covered by the
  client echo filter, payload unchanged because `/ax` and classic may run cached bundles).
- Renderers printing block text as plain text: dashboard BlockRenderer 4 sites, aria BlockRenderer 2
  sites — all 6 now strip markdown. `AriaBriefingCard` renders blocks through the dashboard renderer
  (covered). `action_card` has no case in the dashboard renderer — recorded, not added (no lane
  sends it any more; adding a new block renderer is out of scope).

**Mutation checks** (`answer-echo.test.ts` + `council-latency.test.ts`, 20 tests)
- revert `answer-council.ts` to HEAD → 1 red (setup coach blocks assertion).
- `isAnswerEcho` forced false → 2 red.
- link-stripping line removed from `stripMarkdownToPlainText` → 3 red.

**Gates** — tsc 0 · vitest 375 files / 3115 tests green · eslint 0 errors (3 pre-existing warnings)
· build: SIGKILL (OOM), not completed · canon rail: see end of log.

**Test changed:** `council-latency.test.ts` asserted the old lead + `action_card` blocks; rewritten
to assert `blocks: []` and the linked list in the response, with the reason in the file.
