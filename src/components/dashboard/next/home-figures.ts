import { addDaysYmd } from '@/lib/date-au'

export interface Day { date: string; revenue: number; count: number }
/** The last `n` days against the `n` before them. No earlier sales means no comparison, not a made-up one. */
export function summarise(rows: Day[], n: number) {
  const days = rows.slice(-n), prior = rows.slice(-2 * n, -n), sum = (l: Day[]) => l.reduce((a, d) => a + d.revenue, 0)
  const total = sum(days), before = sum(prior)
  return { days, total, before, count: days.reduce((a, d) => a + d.count, 0), change: prior.length === n && before > 0 ? ((total - before) / before) * 100 : null, best: days.reduce((b, d, i) => (d.revenue > days[b].revenue ? i : b), 0) }
}

type Reply = { daily?: { date: string; revenue: number; count: number }[]; today?: string; summary?: { transaction_count?: number } | null }
/** SPEED-2 — one request for the whole period. It used to be one a week (nine for a month), from when the report stopped at 1,000 sales; it reads every page now. */
export async function readDays(n: number, get: (query: string) => Promise<Reply>): Promise<Day[] | null> {
  const r = await get('days=' + n); if (!r.today || !Array.isArray(r.daily)) return null
  const at = new Map(r.daily.map(d => [d.date, d]))
  return Array.from({ length: n }, (_, i) => { const date = addDaysYmd(r.today!, i - n + 1), d = at.get(date); return { date, revenue: Number(d?.revenue) || 0, count: Number(d?.count) || 0 } })
}
