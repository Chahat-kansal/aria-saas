// FIX-HONESTY-1 — ONE page insight per page view.
//
// Live bug (phone audit, 20 Dec 2026): every dashboard page with an "Aria says" card ALSO showed the
// shell's AriaAwarenessBar strip. Both POSTed /api/aria/page-insight — two model calls per view —
// and where both answered (customers, marketing, orders, reviews, winback, profit-leaks) the owner
// read the same advice twice, in slightly different words, stacked on top of each other.
//
// The card is the page's own, richer surface (it carries page_data), so it wins. A mounted card
// registers its pathname here; the strip waits briefly before fetching and stands down — no request,
// no render — when a card has claimed the page. If a card mounts later (a page that renders it only
// after its own data loads), the strip hides itself on the event, so the advice is never shown twice.
//
// Client-only module state. Safe to import from 'use client' components; never imported server-side.

const claimed = new Map<string, number>()
export const ARIA_SAYS_CLAIM_EVENT = 'aria-says:claimed'

export function normalisePath(path: string): string {
  const p = (path.split(/[?#]/)[0] || '/').replace(/\/+$/, '')
  return p === '' ? '/' : p
}

/** Called by a mounted AriaSays. Returns the release function for its unmount. */
export function claimPageInsight(path: string): () => void {
  const key = normalisePath(path)
  claimed.set(key, (claimed.get(key) ?? 0) + 1)
  try { window.dispatchEvent(new CustomEvent(ARIA_SAYS_CLAIM_EVENT, { detail: { path: key } })) } catch { /* SSR / no window */ }
  return () => {
    const n = (claimed.get(key) ?? 1) - 1
    if (n <= 0) claimed.delete(key)
    else claimed.set(key, n)
  }
}

export function isPageInsightClaimed(path: string): boolean {
  return (claimed.get(normalisePath(path)) ?? 0) > 0
}

/**
 * "Take action →" that points at the page the owner is already on does nothing. True when `link`
 * resolves to the same path as `current` (query and hash ignored), so the caller can omit it.
 */
export function isSelfLink(link: string | null | undefined, current: string): boolean {
  if (!link) return false
  if (/^[a-z]+:\/\//i.test(link)) return false
  return normalisePath(link) === normalisePath(current)
}

/** Test seam. */
export function __resetPageInsightClaims(): void { claimed.clear() }

/**
 * FIX-HONESTY-1 — every state the "Aria says" card can be in, and it always reaches a final one.
 * The card used to have no final state for `{ insight: null, no_data: false }`: it showed
 * "Give me a moment, I'm thinking about this…" forever (and fired a second, paid request to try
 * again). That answer now settles as 'nothing' — said plainly, with a Regenerate button.
 */
export type AriaSaysView = 'loading' | 'error' | 'insight' | 'no_data' | 'nothing'

export function ariaSaysView(s: { loading: boolean; error: boolean; result: { insight: string | null; no_data?: boolean } | null }): AriaSaysView {
  if (s.error) return 'error'
  if (s.loading || !s.result) return 'loading'
  if (s.result.insight) return 'insight'
  if (s.result.no_data) return 'no_data'
  return 'nothing'
}
