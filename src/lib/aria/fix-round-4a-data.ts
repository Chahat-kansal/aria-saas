// FIX-ROUND-4A P7 — the third phone audit's data minors, as pure functions so each is testable.
// Each one replaces a number or word the owner saw that was not true for a business with no data.

/** Modes of /api/aria/business-brain whose whole subject is the product list. */
const PRODUCT_MODES = new Set(['reorder', 'inventory'])

/**
 * Smart reorder (audit T8): 15–30 s on "Checking connected business records…" before an empty state,
 * for a business with 0 products. With no products there is nothing for the model to plan; returns
 * the missing-data list to answer with immediately, or null when the model should run.
 */
export function brainMissingWithoutModel(mode: string, rawCounts: { products?: number } | null | undefined): string[] | null {
  if (!PRODUCT_MODES.has(mode)) return null
  return (rawCounts?.products ?? 0) === 0 ? ['products'] : null
}

/**
 * Inbox (audit T11): "sentiment: stable" with zero interactions. A trend needs interactions; with
 * none it is unknown. Old cached summaries (24 h) still carry 'stable' with the no-data headline.
 */
export const NO_INTERACTIONS_HEADLINE = 'No customer interactions yet this period.'
export function sentimentLabel(s: { sentiment?: string | null; headline?: string | null } | null | undefined): string {
  if (!s) return '—'
  const v = (s.sentiment ?? '').trim().toLowerCase()
  if (!v || v === 'unknown' || s.headline === NO_INTERACTIONS_HEADLINE) return '—'
  return v
}

/**
 * Profit leaks (audit N10): the chart plotted every RUN, so four runs over two days drew an axis
 * "19 Dec 19 Dec 19 Dec 20 Dec". One point per venue-calendar day — that day's latest run.
 * `history` is newest-first (as the API returns it); output is oldest-first for the chart.
 */
export function dailyLeakSeries(
  history: Array<{ run_at: string; total_leak_cents: number | null }>,
  timeZone = 'Australia/Melbourne',
): Array<{ date: string; leaks: number }> {
  const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const label = new Intl.DateTimeFormat('en-AU', { timeZone, month: 'short', day: 'numeric' })
  const seen = new Map<string, { date: string; leaks: number; at: number }>()
  for (const h of history) {
    const t = new Date(h.run_at)
    if (Number.isNaN(t.getTime())) continue
    const k = dayKey.format(t)
    const prev = seen.get(k)
    if (!prev || t.getTime() > prev.at) seen.set(k, { date: label.format(t), leaks: Math.round((h.total_leak_cents ?? 0) / 100), at: t.getTime() })
  }
  return [...seen.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => ({ date: v.date, leaks: v.leaks }))
}

/**
 * Dashboard 7-day revenue (audit T4): `'A$' + Math.round(v/1000) + 'k'` printed "A$0k" four times for
 * a $0 series. Thousands only when the series reaches $1,000; whole dollars from $10; cents below.
 * Returns null when the series is all zero — there is no scale to label (the caller hides the ticks).
 */
export function revenueAxisTick(v: number, seriesMax: number): string | null {
  if (!(seriesMax > 0)) return null
  const n = Number.isFinite(v) ? v : 0
  if (seriesMax >= 1000) return n === 0 ? 'A$0' : `A$${(n / 1000).toFixed(seriesMax >= 10000 ? 0 : 1)}k`
  if (seriesMax >= 10) return `A$${Math.round(n)}`
  return `A$${n.toFixed(2)}`
}

/**
 * Shift reports (audit T12): "Labour cost A$0.00 / Revenue A$0.00" beside "No timesheet or sales data
 * found". With neither there is no figure to show — "—", not a measured zero.
 */
export function labourCardHasData(w: { total_labour_dollars: number; total_revenue: number; by_staff: unknown[] }): boolean {
  return !(w.total_labour_dollars === 0 && w.total_revenue === 0 && w.by_staff.length === 0)
}
