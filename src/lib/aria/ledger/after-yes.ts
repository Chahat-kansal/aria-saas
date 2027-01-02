import { addDaysYmd } from '@/lib/date-au'

/**
 * V20 — ONE LINE FOR EVERY YES: what was done, the figure before, the figure after on a date fixed when the yes was given, or "cannot tell".
 *
 * Both figures are counted from the till, over the 14 whole days before the yes and the 14 after it. The day of the yes is in neither. It is before
 * and after, and it is written that way: nothing here says one thing caused another, and nothing is added up into a saving.
 * Pure. after-yes-load.ts reads.
 */
export const DAYS = 14
const ENOUGH_DAYS = 7, ENOUGH_SOLD = 20
export type Queue = 'decision' | 'agent' | 'ask'
export interface Yes { id: string; from: Queue; title: string; /** The venue's day. */ on: string; /** Aria did it, or only kept the yes. */ done: boolean; kind: string; product: { id: string; name: string | null } | null; /** Kept by the roster ledger. */ cost: { before: number | null; after: number | null; week: string | null } | null }
export interface Line {
  id: string; on: string; what: string; done: string
  measure: string | null; before: string | null; after: string | null
  state: 'known' | 'waiting' | 'cannot_tell'; /** When the after figure is read. */ read_on: string | null
  /** Why not, or what else moved. */ note: string | null
}
export interface Day { revenue: number; sales: number }
export interface Figures { today: string; days: Map<string, Day>; /** product → day → units */ sold: Map<string, Map<string, number>> }

const money = (n: number) => '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const short = (ymd: string) => `${Number(ymd.slice(8, 10))}/${Number(ymd.slice(5, 7))}`
/** Money, prices, offers and posts show in takings. A yes about anything else has no figure in the till to read. */
const TILL = /price|promo|discount|offer|campaign|winback|post|reel|sms|email|menu|marketing|revenue|reward|happy|special|hours/i

function window(f: Figures, on: string, side: 'before' | 'after', productId: string | null) {
  let open = 0, sales = 0, revenue = 0, units = 0
  const s = productId ? f.sold.get(productId) : undefined
  for (let i = 1; i <= DAYS; i++) {
    const day = addDaysYmd(on, side === 'before' ? -i : i), d = f.days.get(day)
    if (d && d.sales > 0) { open++; sales += d.sales; revenue += d.revenue }
    units += s?.get(day) ?? 0
  }
  return { open, sales, revenue: Math.round(revenue * 100) / 100, units: Math.round(units * 1000) / 1000 }
}

export function lineFor(y: Yes, f: Figures, others: Yes[]): Line {
  const base = { id: y.from + ':' + y.id, on: y.on, what: y.title, done: y.cost ? 'You changed it' : y.done ? 'Done by Aria' : 'You said yes. Whether it was then done is not recorded.' }
  const none = (note: string): Line => ({ ...base, measure: null, before: null, after: null, state: 'cannot_tell', read_on: null, note })
  if (y.cost) {
    const { before, after, week } = y.cost, m = 'Planned cost of the roster' + (week ? ' for the week of ' + short(week) : '')
    return before === null || after === null ? { ...none('A pay rate was missing, so the cost of that roster is not known.'), measure: m, before: before === null ? null : money(before / 100), after: after === null ? null : money(after / 100) }
      : { ...base, measure: m, before: money(before / 100), after: money(after / 100), state: 'known', read_on: y.on, note: null }
  }
  if (!y.product && !TILL.test(y.kind)) return none('Nothing the till records would show this one.')
  const b = window(f, y.on, 'before', y.product?.id ?? null), read_on = addDaysYmd(y.on, DAYS + 1)
  const measure = y.product ? `${y.product.name ?? 'This item'} sold in ${DAYS} days` : `Takings in ${DAYS} days`
  const show = (w: typeof b) => (y.product ? String(w.units) : money(w.revenue))
  if (b.open < ENOUGH_DAYS) return { ...none(b.open ? `There were sales on only ${b.open} of the ${DAYS} days before it, which is too few to compare.` : `Your till has no sales in the ${DAYS} days before it.`), measure }
  if (f.today < read_on) return { ...base, measure, before: show(b), after: null, state: 'waiting', read_on, note: null }
  const a = window(f, y.on, 'after', y.product?.id ?? null)
  const few = a.open < ENOUGH_DAYS ? `There were sales on only ${a.open} of the ${DAYS} days after it, which is too few to compare.`
    : y.product && b.units + a.units < ENOUGH_SOLD ? `Only ${b.units + a.units} were sold in all that time, which is too few to compare.` : null
  if (few) return { ...none(few), measure, before: show(b), after: show(a) }
  const also = others.filter(o => o !== y && !o.cost && Math.abs(Date.parse(o.on) - Date.parse(y.on)) < DAYS * 86_400_000 && (y.product ? o.product?.id === y.product.id : TILL.test(o.kind) || !!o.product)).length
  const open = a.open !== b.open ? `The shop had sales on ${b.open} days before and ${a.open} after. ` : ''
  return { ...base, measure, before: show(b), after: show(a), state: 'known', read_on, note: (open + (also ? `You said yes to ${also} other ${also === 1 ? 'thing' : 'things'} in the same weeks, so these figures belong to all of them.` : '')).trim() || null }
}
export const linesFor = (all: Yes[], f: Figures): Line[] => all.map(y => lineFor(y, f, all)).sort((a, b) => b.on.localeCompare(a.on))
