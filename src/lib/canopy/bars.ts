/** CANOPY-AIR-4 — seven bars for the sales card. Pure. */
import type { ShiftView } from './shift'
export interface SaleBar { /** Under the bar. */ name: string; /** Read out. */ say: string; value: number; usual: number; on: boolean }
const hour = (h: number) => { const x = ((h % 24) + 24) % 24; return `${x % 12 || 12} ${x < 12 ? 'am' : 'pm'}` }
/** The day in at most seven equal parts: the shop's hours, stretched to cover any hour that had a sale, so the bars always add up to the total. */
export function dayBars(v: Pick<ShiftView, 'sales' | 'hours' | 'now_hour' | 'phase' | 'overdue'>): SaleBar[] {
  const s = v.sales; if (!s) return []
  const usual = s.usual_days >= 2 ? s.usual_by_hour : {}, sold = [...Object.entries(s.by_hour), ...Object.entries(usual)].filter(([, n]) => n > 0).map(([h]) => Number(h))
  const from = Math.floor(Math.min(v.hours?.open ?? 8, ...sold)), to = Math.max(Math.ceil(Math.max(v.hours?.close ?? 17, ...sold.map(h => h + 1))), from + 7), step = Math.ceil((to - from) / 7), now = v.phase === 'running' && !v.overdue ? v.now_hour : null
  const add = (by: Record<number, number>, a: number) => { let c = 0; for (let h = a; h < a + step; h++) c += Math.round((by[h] ?? 0) * 100); return c / 100 }
  return [...Array(7)].map((_, i) => { const a = from + i * step; return { a, bar: { name: hour(a), say: step === 1 ? hour(a) : `${hour(a)} to ${hour(a + step)}`, value: add(s.by_hour, a), usual: add(usual, a), on: now !== null && now >= a && now < a + step } } }).filter(x => x.a < to).map(x => x.bar)
}
/** The day that took the most, by name. null when there were no sales at all. */
export function bestDay(week: Array<{ date: string; total: number }>): string | null {
  const b = week.reduce((x, d) => (d.total > x.total ? d : x), { date: '', total: 0 })
  return b.total > 0 ? (b === week[week.length - 1] ? 'Today' : new Date(b.date + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'long' })) : null
}
