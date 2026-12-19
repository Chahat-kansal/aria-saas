// FIX-MOBILE-2 (20 Dec 2026) — read a page's starting tab from the URL (`?tab=…`).
// The sidebar links "Marketplace enquiries" to /dashboard/marketplace?tab=enquiries, but the page
// always started on its first tab, so the link was dead. Pure so it can be tested without a DOM.

/** Returns `raw` when it is one of `allowed`, otherwise `fallback`. Case-insensitive, trims spaces. */
export function tabFromQuery<T extends string>(raw: string | null | undefined, allowed: readonly T[], fallback: T): T {
  if (!raw) return fallback
  const v = raw.trim().toLowerCase()
  const hit = allowed.find(a => a.toLowerCase() === v)
  return hit ?? fallback
}

/** Reads `?tab=` from the current browser URL (client only; returns fallback on the server). */
export function tabFromLocation<T extends string>(allowed: readonly T[], fallback: T): T {
  if (typeof window === 'undefined') return fallback
  return tabFromQuery(new URLSearchParams(window.location.search).get('tab'), allowed, fallback)
}
