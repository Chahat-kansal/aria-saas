# RUN-TRUST-1 — Fact-stamped numbers (report move 7, "Numbers with receipts")

## Summary (read this first)

- **One phase, one local commit, not pushed** (run instruction: commit locally only).
- **What the owner gets:** in an Ask Aria answer, tapping a figure that Aria computed opens a
  receipt: **what it is**, **source** (table and filter), **window** (in the venue's clock, e.g.
  `7–13 Dec 2026 AEDT`, or `19 Dec 2026 so far AEDT`), and **when it was computed**. A `$` or `%`
  figure that matches nothing computed this turn is shown **untraced**: dotted grey, muted ink, and
  tapping it gives the reason. It is never shown as fact. Counts ("31 customers") are now matched
  as well, but only against count receipts.
- **Three things to know:**
  1. **Most of this already existed** (MS16 p4 clickable figures, S3 stored provenance, S6
     unambiguous labels, M18 anchor set). TRUST-1 adds the receipt to the existing carrier; it is
     not a fourth copy. **No DDL:** receipts ride inside the existing `messages` JSONB.
  2. **A label was false and has been corrected.** The council's `coveragePct` was labelled
     "Share of sales with a customer attached." but is computed as payments ÷ completed sales over
     7 days. It now reads "Share of completed sales with a payment recorded, last 7 days."
  3. **Found by rendering the component:** figure ids restarted at 0 inside every element, so the
     first figure in a `<strong>` and the first in its `<p>` shared an id, and one tap opened two
     panels. Ids are now keyed by the element's source offset. Fixed.

## PHASE 1 — receipts on the existing provenance carrier

**Preflight (what existed).**
- `figure-provenance.ts`: `segmentFigures` (verified / estimated / plain) and `buildProvenance`.
- `TurnProvenance {anchors, anchorLabels}`: stored per message by `upsertConversation`, and returned
  in the live payload.
- `anchors.ts` `loadAnchorSet`: 6 labelled figures from the canonical `getRevenueSnapshot` /
  `getRevenueForRange`, both of which already return `window_start`, `window_end` and `computed_at`.
- The council builds its own 9-pair `buildProvenance`.
- `compute/provenance.ts` `Provenance` covers compute functions; it is not carried to answers.
  Reused conceptually (the same `rule` text), not duplicated.
- Renderer: `AnswerMarkdown.tsx`. Styles: `ask-aria-transition.css`. This sheet is this surface's
  own design system (Outfit, blue tokens), so it was followed rather than Fraunces/forest green.

**Files**
- `src/lib/aria/figure-receipt.ts` (new): `FigureReceipt`, `formatWindow`, `inclusiveEnd`,
  `formatComputedAt`, `isReceipt`. Pure.
- `src/lib/aria/figure-provenance.ts`: optional `receipt` on anchors and segments, and an opt-in
  `untraced` tier (`markUntraced`) with reasons. Opt-in count matching (`matchCounts`): counts match
  only count receipts, exactly. Kind-aware matching: a `$31` can no longer be vouched for by
  "31 customers". Anchors without a receipt behave as before. `answerSurfaceInput()` was added.
  **Default behaviour is unchanged for every other caller** (Works plan/report).
- `ask/pipeline/types.ts`: `LabelledFigure.receipt?` and `TurnProvenance.receipts?` were added
  (additive).
- `ask/pipeline/anchors.ts`: every figure gets a receipt built from the snapshot's own window and
  `computed_at`.
- `ask/pipeline/turn-persistence.ts`: `provenanceOf` passes the receipt through.
- `ask/strategies/answer-council.ts`: receipts for all 9 pairs, built from the exact `gte`/`lt`
  bounds of its queries. One label was corrected (see above).
- `components/ask-aria-ax/AnswerMarkdown.tsx`: receipt panel and untraced treatment, plus
  `aria-expanded`/`aria-label`. Nothing is flagged while streaming. Figure ids are offset-keyed.
- `styles/ask-aria-transition.css`: APPENDS only. Hover/focus states, a dotted untraced style, a
  0.28s panel reveal on the sheet's `--ease`, and a receipt grid with tabular numerals. The sheet's
  existing `prefers-reduced-motion` rule switches the motion off.
- Tests: `figure-receipt.test.ts` (new, 23 tests). Two existing regex pins were rewritten (not
  deleted) to allow the new `node` and `receipt` arguments: `answer-markdown.test.ts` and
  `provenance-chain.test.ts`.

**Sibling sweep.**
- `buildProvenance(` call sites: 2 (council, turn-persistence). Both now carry receipts.
- `segmentFigures(` consumers: AnswerMarkdown, `works/plan-shape.ts`, `works/report.ts`. The Works
  consumers were deliberately left on the old contract because the flag is opt-in.
- Client provenance types still name only `{anchors, anchorLabels}` in 4 places (`useAriaStream`,
  `thread-session`, `conversation-branch`, `ThreadsPanel`). Receipts pass through at runtime
  because the object is passed whole. Those types were not widened (minimal change).

**Mutation checks** (each reverted afterwards). All four went red.
- `flaggable = false`: 4 tests red.
- Kind filter replaced with `true`: 1 red.
- `provenanceOf` dropping `receipt`: 1 red.
- Renderer bypassing `answerSurfaceInput`: 1 red.

**Gates**
- `tsc --noEmit` (full, 6 GB heap): 0.
- Full `vitest`: 302 files and 2,602 tests green. This tree included the other worker's uncommitted
  changes.
- eslint on touched files: clean.
- canon-rail-guard `--working-tree`: pass.
- `npm run build`: not run (memory-constrained shared box, not in this run's gate list).
- Hook: not run (no push).

**Cost.** No LLM call or prompt was touched, so there is no RULE 11 line.

**Not done, and why**
- **Not verified in a browser.** The real `AnswerMarkdown` was rendered to HTML with
  `react-dom/server` via a throwaway tsx script. That proved the receipt rows, the untraced reason,
  and that 5 figures produce 5 unique ids each opening exactly one panel. Hover, focus, animation,
  contrast and a real `/api/aria/ask` turn returning `receipts` are not verified. To check: ask
  "how much did we take this week?" on Sip, tap the figure, and confirm the Window row.
- Vitest cannot render `.tsx` (tsconfig `jsx: preserve`), so the renderer wiring is pinned by
  source assertions plus the pure `answerSurfaceInput` test. Changing the vitest config is outside
  this domain.
- No historical backfill. Stored turns without receipts show the label only, as before.
- Receipts cover the anchor sets only: 6 lean and 9 council. Figures from tool results, health,
  goal, benchmark or hypothesis sets carry no per-value receipt, so they render untraced if the
  model cites them. That is honest, but it may look noisy on council answers. The next step is
  per-value receipts for those sets.

**Discovered**
- The council's Tuesday-average bucketing uses a fixed UTC+10 offset, so in AEDT (Oct–Apr) days
  are bucketed one hour off. The receipt states this. Not fixed (out of scope).
- The general and legacy lanes carry no provenance, so with this change every `$`/`%` in those
  answers renders untraced. That is intended per move 7, and it will be visible.
