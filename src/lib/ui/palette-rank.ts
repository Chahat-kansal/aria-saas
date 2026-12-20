// FIX-ROUND-4B Phase 5 — phone audit T7: typing "Customers" in ⌘K offered /pos/customers and never
// /dashboard/customers (it was not in the list at all). Page results are now ranked: an exact label
// match first, then label-starts-with, then label-contains, then description/href matches — and within
// each band, an owner in the dashboard gets /dashboard routes before /pos routes (a cashier in /pos gets
// the reverse). Same filter as before (label, description or href contains the query), same cap of 5.

export interface RankableRoute { label: string; href: string; description: string }

function band(r: RankableRoute, q: string): number {
  const label = r.label.toLowerCase()
  if (label === q) return 0
  if (label.startsWith(q)) return 1
  if (label.includes(q)) return 2
  return 3
}

function contextRank(href: string, pathname: string | null | undefined): number {
  const inPos = !!pathname && (pathname === '/pos' || pathname.startsWith('/pos/'))
  const isPos = href === '/pos' || href.startsWith('/pos/')
  if (inPos) return isPos ? 0 : 1
  return isPos ? 1 : 0
}

export function rankNav<T extends RankableRoute>(routes: T[], query: string, pathname?: string | null, limit = 5): T[] {
  const q = query.toLowerCase()
  return routes
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.label.toLowerCase().includes(q) || r.description.toLowerCase().includes(q) || r.href.includes(q))
    .sort((a, b) =>
      band(a.r, q) - band(b.r, q) ||
      contextRank(a.r.href, pathname) - contextRank(b.r.href, pathname) ||
      a.i - b.i)
    .slice(0, limit)
    .map(({ r }) => r)
}
