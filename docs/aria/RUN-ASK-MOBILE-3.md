# RUN-ASK-MOBILE-3 — Ask Aria mobile findings A–E (19 Dec 2026)

Source: live check of www.ariaos.site/dashboard/ask-aria at 500px, council answer to
"How is my business doing this week and what should I do next?". Ad-hoc run, one commit per item,
committed locally, NOT pushed (coordinator pushes). Pre-push hook therefore did not run on these
commits; tsc / vitest / canon-rail / eslint were run by hand before each.

## A — Priority-actions text invisible
- Cause: `src/components/dashboard/BlockRenderer.tsx` is dark-canvas only — all text colours were
  literal `rgba(255,255,255,a)`. On the light `.ax-surface` that is white on near-white; only the
  emoji and the green "Do it" button were visible. Not a width bug — it was invisible at every width,
  mobile is just where it was looked at. Text columns also lacked `minWidth:0`.
- Fix: `src/lib/aria/block-ink.ts` `blockInk(a)` → `var(--blk-ink-{hi|mid|lo}, rgba(255,255,255,a))`
  (fallback = the exact original literal, so the dark hosts — AriaBriefingCard, classic page — are
  unchanged). `.ax-surface` defines the tiers with its own tokens (--ink / --ink2; --ink3 avoided,
  ~2.5:1). 49 text literals + 3 locals swept; `minWidth:0, overflowWrap:'anywhere'` on 3 text columns.
- Sweep: `color: 'rgba(255,255,255` in BlockRenderer → 0 left. Borders/backgrounds still white-alpha
  (cards have faint/no outline on light) — not text, left.
- Proof: SSR render of an action_list → titles present, colours `var(--blk-ink-hi, …)`.
  No headless Chromium in this env, so computed colour was NOT measured in a browser.
- Mutation: restoring one literal → 1 red; dropping `--blk-ink-lo` from the CSS → 1 red.

## B — Raw app paths in answer text
- Fix: `src/lib/aria/answer-app-links.ts` `linkifyAppPaths()` rewrites ONLY a parenthesised bare
  route under an app root taken from `PRODUCT_MAP` (dashboard / pos / staff) into
  `([open <Feature>](/path))`; labels from `PRODUCT_MAP.feature`, else humanised last segment
  ("Import data"). Skips existing markdown links, fenced + inline code, `/api`, `//host`, and any
  bracket that is not a bare path (money/allergen text cannot match). Wired in
  `AnswerMarkdown.tsx` before `stabiliseStreamingMarkdown`; the `a` renderer now navigates in place
  for `isAppPath` hrefs (allowlisted) and keeps new-tab/noopener for everything else.
- Chosen over "strip when a Do it action already links there": the blocks arrive separately from the
  prose and matching their prompts to paths is guesswork; a link is useful either way.
- Proof: SSR render — `<a href="/pos/products" class="ax-applink">open Products</a>` etc.; external
  link still `target=_blank`; "$12.50 (/wk)" untouched.
- Mutation: helper short-circuited → 2 red; wiring removed from AnswerMarkdown → 1 red.
- Not done: links are plain `<a>` (full navigation), not next/link.

## C — Contradictory day counts ("5 days away" / "6 days" for Christmas)
- Cause: `venueClockLine` capped the prompt's occasions at the 4 soonest, with no instruction to
  quote counts verbatim; the model computed one itself.
- Prompt fact (no answer-council.ts edit): `src/lib/aria/venue-clock.ts` `venueClockLine` now lists
  the 4 soonest PLUS every trade-peak date in the horizon (`TRADE_PEAK_NAMES`: Christmas Eve,
  Christmas Day, Boxing Day, New Year's Eve, New Year's Day) and says the counts are computed, quote
  exactly, "Christmas" alone = Christmas Day. Reaches the council via `lifecycleClockFacts`
  (VENUE_CLOCK line) and the morning cron through the same summary.
- Post-check: `src/lib/aria/day-count-check.ts` (`upcomingDatesFromContext`, `reconcileDayCounts`) +
  `response-validator.ts` Check 7 (`applyDayCountCheck`, wrapper around the unchanged core,
  council path only). Facts are read back out of the council's own groundTruth
  (`business_health.venue_clock.upcoming_dates`); no facts → no change. Mismatched "N days" within
  45 chars of a named date in the same sentence is rewritten to the fact. healReason left as the
  core's (no new union member → no new logged value); a console.warn records corrections.
- Live case on 19 Dec: "Christmas trading kicks in (5 days away)" → "(6 days away)".
- Mutation: wrapper bypassed → 1 red; trade-peak inclusion removed → 1 red; rewrite disabled → 5 red.
- Cost (RULE 11): ~+45 input tokens on the council/morning prompts; model AI as-is $1.0557/biz/day
  (unchanged at 4 dp).
- Not done: main (non-council) path not post-checked — its rawResponse still carries `<json_blocks>`,
  so swapping healedText there is unsafe without a separate change in main.ts.

## D — "← Back to welcome" pill over the composer caption
- Fix (CSS append, `src/styles/ask-aria-transition.css`): below 760px the composer `.write` reserves
  a 56px strip under the caption and the pill sits centred in it (bottom 10px, smaller padding).
  Desktop unchanged. Nothing removed.
- Proof: `src/lib/aria/ask-mobile-layout.test.ts` checks geometry from the sheet's own numbers
  (pill top 44px < caption bottom 78px from the surface edge). No browser here — not pixel-measured.
- Mutation: strip back to 18px → 1 red.
- Gate note: full vitest showed 2 red in `stop-generating.test.ts` from the latency worker's
  UNCOMMITTED `src/app/api/aria/ask/route.ts` edits; the same suite on a clean worktree of HEAD + this
  change is green (73/73 for the touched + stop-generating tests). Not mine, not touched.

## E — Suggested-question chips low contrast
- Cause: `src/components/aria/ChatSuggestions.tsx` is dark-canvas styled (#d1d5db text, white-alpha
  bg) and was migrated onto the light welcome screen: ~1.4:1.
- Fix: chip colours read `--sugg-ink/-bg/-line` with the old values as fallbacks (classic page
  unchanged); `.ax-surface` sets ink #101828 on #FFFFFF (≈17:1, also ≥4.5 on the lightest surface
  stop #EFF3FF) with a hairline; hover goes blue; loading bars made visible on white.
- Proof: WCAG contrast computed in `ask-mobile-layout.test.ts` from the sheet's own tokens; SSR
  render shows the var() styles. Mutation: ink → --ink3 → 1 red.
- Gates: full vitest on a clean worktree of HEAD + E = 372 files / 3095 tests green (main tree has
  the latency worker's uncommitted edits, see D).

## Summary
5 items, 5 commits (A 524f5f3, B 498dbe8, C 648a86e, D 24478d1, E below), all local, not pushed.
1. Root cause of A and E is the same: two dark-canvas components (BlockRenderer, ChatSuggestions)
   were migrated onto the light Ask Aria surface. Both now theme via CSS vars with dark fallbacks.
2. C's raw counts are now fact-lines + a deterministic post-check; council path only.
3. Nothing was verified in a real browser (no Chromium here) — owner should look at 500px:
   Priority actions text, "open Products" links, back pill under caption, chip contrast.
