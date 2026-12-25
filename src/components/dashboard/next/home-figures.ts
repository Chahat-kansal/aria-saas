import { addDaysYmd } from '@/lib/date-au'

export interface Day { date: string; revenue: number; count: number }
/** The last `n` days against the `n` before them. No earlier sales means no comparison, not a made-up one. */
export function summarise(rows: Day[], n: number) {
  const days = rows.slice(-n), prior = rows.slice(-2 * n, -n), sum = (l: Day[]) => l.reduce((a, d) => a + d.revenue, 0)
  const total = sum(days), before = sum(prior)
  return { days, total, before, count: days.reduce((a, d) => a + d.count, 0), change: prior.length === n && before > 0 ? ((total - before) / before) * 100 : null, best: days.reduce((b, d, i) => (d.revenue > days[b].revenue ? i : b), 0) }
}

type Reply = { daily?: { date: string; revenue: number; count: number }[]; today?: string; summary?: { transaction_count?: number } | null }
/** The database hands back at most 1,000 rows a time, so the period is read a week at a time. A week that is still full cannot be totalled: null, never a short total. */
export async function readDays(n: number, get: (query: string) => Promise<Reply>): Promise<Day[] | null> {
  const first = await get('days=7'); if (!first.today || !Array.isArray(first.daily)) return null
  const spans: string[] = []
  for (let back = 7; back < n; back += 7) spans.push(`from=${addDaysYmd(first.today, -Math.min(n - 1, back + 6))}&to=${addDaysYmd(first.today, -back)}`)
  const all = [first, ...(await Promise.all(spans.map(get)))]
  if (all.some(r => !Array.isArray(r.daily) || Number(r.summary?.transaction_count ?? 0) >= 1000)) return null
  const at = new Map(all.flatMap(r => r.daily!).map(d => [d.date, d]))
  return Array.from({ length: n }, (_, i) => { const date = addDaysYmd(first.today!, i - n + 1), d = at.get(date); return { date, revenue: Number(d?.revenue) || 0, count: Number(d?.count) || 0 } })
}
