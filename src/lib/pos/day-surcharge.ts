/**
 * POS-2 — a weekend or public-holiday surcharge. Off until the owner turns a day on. Pure.
 *
 * Not a CARD surcharge: those stay stopped (compute/card-cost.ts). This one is for the day, whatever the
 * customer pays with.
 *
 * ACCC, "Displaying prices" (https://www.accc.gov.au/business/pricing/price-displays, page dated 26 Nov 2026,
 * read 23 Dec 2026): the menu must carry "A surcharge of [percentage] applies on [day or days].", at least as
 * prominent as the most prominent price. A surcharge on every day has to be inside the price instead, which is
 * why only Saturday, Sunday and public holidays can be chosen here.
 *
 * On a bill it is a line of its own (DAY_SKU), so the receipt, the GST and the reports have it without a new
 * column. It carries GST in the same proportion as what was sold: a GST-free part becomes its own line.
 */
import { AU_HOLIDAY_COVERAGE, isAuPublicHoliday, normaliseAuState } from '@/lib/au-public-holidays'
import { DAY_SKU, addUp, netLines } from '@/lib/pos/sale-lines'
import { venueClock } from '@/lib/pos/venue-clock'

export const DAY_KINDS = ['saturday', 'sunday', 'public_holiday'] as const
export type DayKind = (typeof DAY_KINDS)[number]
export type DayRules = Record<DayKind, number | null>
export const NO_DAYS: DayRules = { saturday: null, sunday: null, public_holiday: null }
export const MAX_PERCENT = 50
export interface RuleRow { id?: string; payment_type?: string | null; amount_type?: string | null; amount?: number | string | null; is_active?: boolean | null; day_of_week?: number[] | null }
export interface Venue { timezone?: string | null; state?: string | null }

/** How each day is stored in pos_surcharge_rules. */
export const kindOf = (r: RuleRow): DayKind | null =>
  r.payment_type === 'public_holiday' ? 'public_holiday' : r.payment_type !== 'day' || r.day_of_week?.length !== 1 ? null : r.day_of_week[0] === 6 ? 'saturday' : r.day_of_week[0] === 0 ? 'sunday' : null
export const isDayRule = (r: RuleRow): boolean => r.payment_type === 'day' || r.payment_type === 'public_holiday'
export const validPercent = (v: unknown): number | null => { const n = Math.round(Number(v) * 100) / 100; return v != null && v !== '' && n > 0 && n <= MAX_PERCENT ? n : null }

export function readDayRules(rows: RuleRow[] | null | undefined): DayRules {
  const out = { ...NO_DAYS }
  for (const r of rows ?? []) { const k = kindOf(r); if (k && r.is_active && out[k] == null) out[k] = validPercent(r.amount) }
  return out
}

/** What applies right now, by the clock on the shop's wall. A holiday the table does not know is not charged. */
export function dayNow(rules: DayRules, venue: Venue, at: Date = new Date()): { kind: DayKind; percent: number; label: string } | null {
  const pick = (kind: DayKind, name: string) => { const percent = rules[kind]; return percent ? { kind, percent, label: `${name} surcharge ${percent}%` } : null }
  if (!rules.saturday && !rules.sunday && !rules.public_holiday) return null
  const clock = venueClock(venue.timezone, at), state = normaliseAuState(venue.state)
  const holiday = !!state && isAuPublicHoliday(clock.date, state) === true
  // One surcharge, never two: a holiday on a Sunday is a holiday, if the owner charges for holidays.
  return (holiday ? pick('public_holiday', 'Public holiday') : null) ?? (clock.dow === 6 ? pick('saturday', 'Saturday') : clock.dow === 0 ? pick('sunday', 'Sunday') : null)
}

export interface Sold { total: number; gstFree: boolean }
export interface DayLine { name: string; amount: number; gstFree: boolean }
/** The bill's surcharge lines: on what is really paid (discounts off), split by whether it carries GST. */
export function dayLines(now: ReturnType<typeof dayNow>, sold: Sold[], discount = 0): DayLine[] {
  if (!now) return []
  const net = netLines(sold.map(s => ({ unit_price: s.total, quantity: 1, line_total: s.total })), discount)
  const all = addUp(net, n => n), free = addUp(net, (n, i) => (sold[i].gstFree ? n : 0))
  const of = (n: number) => Math.round(n * now.percent + 1e-6) / 100
  const total = of(all), onFree = free >= all - 0.001 ? total : of(free)
  return [{ name: now.label, amount: Math.round((total - onFree) * 100) / 100, gstFree: false }, { name: now.label + (onFree < total ? ' (GST-free items)' : ''), amount: onFree, gstFree: true }].filter(l => l.amount > 0)
}
export const isDayLine = (l: { product_sku?: string | null }): boolean => l.product_sku === DAY_SKU

const and = (xs: string[]) => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1] : xs[0] ?? '')
/** The words the menu must carry. Null when nothing is charged. */
export function menuNotice(rules: DayRules): string | null {
  const names: Record<DayKind, string> = { saturday: 'Saturdays', sunday: 'Sundays', public_holiday: 'public holidays' }
  const by = new Map<number, string[]>()
  for (const k of DAY_KINDS) { const p = rules[k]; if (p) by.set(p, [...(by.get(p) ?? []), names[k]]) }
  return by.size ? [...by].map(([p, days]) => `A surcharge of ${p}% applies on ${and(days)}.`).join(' ') : null
}
/** What the owner has to know about the holiday dates. */
export function holidayDates(state: string | null | undefined): { state: string | null; until: string | null } {
  const s = normaliseAuState(state)
  return { state: s, until: s ? AU_HOLIDAY_COVERAGE[s].to : null }
}
