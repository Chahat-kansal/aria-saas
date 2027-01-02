/** CANOPY-TOMORROW-1 — what Aria has ready for the next trading day, and the words for it. Pure and client-safe; the reading and the doing are in tomorrow.ts. */
import { addDaysYmd } from '@/lib/date-au'
import { DAY_NAMES } from '@/lib/trading-hours'

export interface PlanLine { id: string; name: string; qty: number; step: number; cost: number | null; why: string }
export interface PlanOrder { supplier_id: string; supplier: string; has_email: boolean; /** The next day they take orders. null = no order days on file. */ takes: string | null; arrives: string | null; lines: PlanLine[] }
export interface PlanPick { id: string; first: string; cost_cents: number | null; note: string }
/** An empty shift, or one whose person can't work it. */
export interface PlanGap { id: string; title: string; when: string; picks: PlanPick[] }
/** A shift for a day nobody is rostered on yet, from the same scheduler as the roster page. */
export interface PlanShift { key: string; staff_id: string; name: string; start: string; end: string; break_minutes: number; role: string | null; outlet_id: string | null; cost_cents: number | null; when: string }
export interface TomorrowPlan {
  date: string; label: string
  /** The day in between is closed by the opening hours. */
  skipped: boolean
  usual: number | null; bookings: { count: number; guests: number } | null
  orders: PlanOrder[]
  /** Low, and nothing says who sells them. The owner picks once: the order itself is what is remembered. */
  no_supplier: PlanLine[]; suppliers: Array<Omit<PlanOrder, 'lines'>>; on_the_way: string[]; to_ring: string[]
  on: Array<{ name: string; when: string }>; usual_people: number | null; gaps: PlanGap[]; build: PlanShift[]; roster_note: string | null
  /** What could not be read. Named, so "nothing to order" is never said about stock nobody could see. */
  unread: string[]
}
export interface PlanYes {
  date: string
  orders: Array<{ supplier_id: string; lines: Array<{ id: string; qty: number }> }>
  fill: Array<{ id: string; staff_id: string }>
  build: Array<Pick<PlanShift, 'staff_id' | 'start' | 'end' | 'break_minutes' | 'role' | 'outlet_id'>>
}
export interface PlanDone { ok: boolean; text: string }

export const dow = (ymd: string) => new Date(ymd + 'T12:00:00Z').getUTCDay()
/** The next day the shop trades. With no hours on file, or a shop closed all week, it is simply the next day. */
export function nextTradingDay(from: string, closed: number[]): { date: string; skipped: boolean } {
  for (let i = 0; i < 7; i++) { const d = addDaysYmd(from, i); if (!closed.includes(dow(d))) return { date: d, skipped: i > 0 } }
  return { date: from, skipped: false }
}
export const labelFor = (date: string, today: string) => date === today ? 'today' : date === addDaysYmd(today, 1) ? 'tomorrow' : DAY_NAMES[dow(date)]
/** A supplier's next delivery day. Suppliers keep them as 0 = Monday … 6 = Sunday. null = no days on file. */
export function nextDelivery(days: number[] | null | undefined, today: string): string | null {
  if (!days?.length) return null
  for (let i = 1; i <= 7; i++) { const d = addDaysYmd(today, i); if (days.includes((dow(d) + 6) % 7)) return i === 1 ? 'tomorrow' : DAY_NAMES[dow(d)] }
  return null
}
const n = (v: number) => (Math.round(v * 10) / 10).toLocaleString('en-AU')
export function whyOrder(r: { on_hand: number; per_day: number; sure: boolean }): string {
  const left = r.on_hand <= 0 ? 'None left' : `${n(r.on_hand)} left`, sells = r.per_day >= 1 ? `sells about ${n(r.per_day)} a day` : `sells about ${n(r.per_day * 7)} a week`
  return `${left}, ${sells}${r.sure ? '' : ', from only a few sales'}`
}
export const hour = (naive: string) => { const h = Number(naive.slice(11, 13)), m = naive.slice(14, 16); return `${h % 12 || 12}${m === '00' ? '' : ':' + m} ${h < 12 ? 'am' : 'pm'}` }
export const span = (a: string, b: string) => `${hour(a)} to ${hour(b)}`

/** What the ticked lines come to. An unknown cost is counted and said, never added as nothing. */
export function orderTotal(lines: Array<{ qty: number; cost: number | null }>): { total: number; unknown: number } {
  let cents = 0, unknown = 0
  for (const l of lines) if (l.qty > 0) { if (l.cost === null) unknown++; else cents += Math.round(l.cost * 100) * l.qty }
  return { total: cents / 100, unknown }
}
const money = (v: number) => '$' + v.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** The button: exactly what pressing it does. null = nothing is ticked. */
export function yesWords(o: { orders: number; ring: number; total: number; unknown: number; people: number }): string | null {
  const parts: string[] = []
  const price = o.total > 0 ? ` (${money(o.total)}${o.unknown ? ' and some with no price on file' : ''})` : o.unknown ? ' (no prices on file)' : ''
  if (o.orders) parts.push(`send ${o.orders} ${o.orders === 1 ? 'order' : 'orders'}`)
  if (o.ring) parts.push(`write up ${o.ring} to ring through`)
  if (parts.length) parts[parts.length - 1] += price
  if (o.people) parts.push(`put ${o.people} ${o.people === 1 ? 'person' : 'people'} on`)
  return parts.length ? `Yes, ${parts.length > 2 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts.join(' and ')}` : null
}
