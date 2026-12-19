/**
 * ASK-MOBILE-3 (A) — text colour for BlockRenderer on any host.
 *
 * BlockRenderer was authored for a dark canvas: every text colour is a literal
 * `rgba(255,255,255,a)`. On the light Ask Aria surface (`.ax-surface`) that is white on
 * near-white, so a "Priority actions" card showed only its emoji and its "Do it" button —
 * the titles and descriptions were in the DOM and invisible.
 *
 * `blockInk(a)` returns a CSS custom property whose FALLBACK is the exact original literal,
 * so every dark host (briefing card, classic page) renders byte-for-byte as before. A light
 * host opts in by defining the three tiers (see ask-aria-transition.css).
 */
export type BlockInkTier = 'hi' | 'mid' | 'lo'

/** Alpha → emphasis tier. ≥ .75 is primary copy, ≥ .45 secondary, below that meta/labels. */
export function blockInkTier(alpha: number): BlockInkTier {
  if (alpha >= 0.75) return 'hi'
  if (alpha >= 0.45) return 'mid'
  return 'lo'
}

export function blockInk(alpha: number): string {
  return `var(--blk-ink-${blockInkTier(alpha)}, rgba(255,255,255,${alpha}))`
}
