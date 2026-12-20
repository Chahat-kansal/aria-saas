// FIX-MOBILE-2 (20 Dec 2026) — "Take action →" must go somewhere.
// /api/aria/page-insight returns, for most pages, a `link` that IS the page the card sits on
// (marketing → /dashboard/marketing, orders → /dashboard/orders …), so the button reloaded the same
// screen and did nothing. When the link points somewhere else it is kept exactly as before. When it
// points back at the current page, the action becomes "ask Aria what to do about this insight" —
// the one next step that is always real — instead of a dead link.

import { stripMarkdownToPlainText } from '@/lib/aria/markdown-lite'

export interface InsightAction { href: string; label: string; selfLink: boolean }

/** Path without query, hash or trailing slash, for comparing two in-app links. */
export function normalisePath(href: string): string {
  const noHash = href.split('#')[0] ?? ''
  const noQuery = noHash.split('?')[0] ?? ''
  const trimmed = noQuery.replace(/\/+$/, '')
  return trimmed || '/'
}

export function insightAction(link: string | null | undefined, currentPath: string | null | undefined, insight: string | null | undefined): InsightAction | null {
  if (!link) return null
  const here = currentPath ? normalisePath(currentPath) : null
  const there = normalisePath(link)
  // A link carrying its own anchor or query (e.g. a tab) is a real destination even on the same path.
  const hasTarget = /[?#]/.test(link)
  if (!here || there !== here || hasTarget) return { href: link, label: 'Take action →', selfLink: false }
  // FIX-ROUND-4A P2 (audit T2) — the link text is a question typed into Ask; it carried the card's
  // raw `**bold**` and its line breaks (%0A%0A). One plain line, no markdown.
  const text = stripMarkdownToPlainText((insight ?? '').trim())
  if (!text) return null
  const q = `What should I do about this? ${text}`
  return { href: `/dashboard/ask-aria?q=${encodeURIComponent(q)}`, label: 'Ask Aria what to do →', selfLink: true }
}
