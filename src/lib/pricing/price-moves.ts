/**
 * M214 — what happened to the amount sold when this shop changed a price before. Plain sums on its own sales, no model, pure and client-safe.
 *
 * A price change is read from what was charged, not from a note of it: the usual price of each day, when it moved by 1% or more and stayed.
 * Each one puts whole weeks before beside the same number of whole weeks after (2 to 4), counted over the days the shop was open, with how the
 * whole shop moved over the same weeks. It is what happened, not what the price caused. Under three changes it will not say what to expect.
 */
import { addDaysYmd } from '@/lib/date-au'

export interface PriceMove { on: string; from: number; to: number; price_pct: number; /** Sold an open day, before and after. */ before: number; after: number; qty_pct: number; weeks: number; /** Number of sales in the whole shop over the same weeks. */ shop_pct: number | null }
export interface PriceMoves {
  moves: PriceMove[]; /** Changes seen that could not be measured: too little time or too few sold on one side. */ not_measured: number
  /** For each 1% on the price, the change in the amount sold: the middle one and the two ends. null = fewer than three measured. */
  per_pct: { mid: number; low: number; high: number } | null; /** The largest change measured, so a bigger one is known to be past the evidence. */ largest_pct: number
}
export interface SoldLine { date: string; quantity: number; unit_price: number; /** Discounted, or the price was typed over at the till: counts as sold, says nothing about the price. */ odd: boolean }
export const ENOUGH_MOVES = 3
const WEEKS_MIN = 2, WEEKS_MAX = 4, HELD_DAYS = 5, ENOUGH_SOLD = 20
const r1 = (n: number) => Math.round(n * 10) / 10, r2 = (n: number) => Math.round(n * 100) / 100, pct = (a: number, b: number) => ((b - a) / a) * 100
const gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

/** `open` = the days the shop sold anything, with how many sales. `today` is not over, so it is left out. */
export function priceMoves(lines: SoldLine[], open: Map<string, number>, today: string): PriceMoves {
  const units = new Map<string, number>(), prices = new Map<string, Map<number, number>>()
  for (const l of lines) {
    if (l.date >= today) continue
    units.set(l.date, (units.get(l.date) ?? 0) + l.quantity)
    if (l.odd || l.quantity <= 0 || l.unit_price <= 0) continue
    const d = prices.get(l.date) ?? new Map<number, number>(), p = r2(l.unit_price); d.set(p, (d.get(p) ?? 0) + l.quantity); prices.set(l.date, d)
  }
  const daily = [...prices].map(([date, m]) => ({ date, price: [...m].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0] })).sort((a, b) => a.date.localeCompare(b.date))
  // Runs of one price. A price seen on fewer than five selling days is a special or a slip, not a change.
  type Run = { price: number; from: string; days: number }
  const join = (rs: Run[]) => rs.reduce<Run[]>((o, r) => { const p = o[o.length - 1]; if (p && Math.abs(pct(p.price, r.price)) < 1) p.days += r.days; else o.push({ ...r }); return o }, [])
  const runs = join(join(daily.map(d => ({ price: d.price, from: d.date, days: 1 }))).filter(r => r.days >= HELD_DAYS))
  const moves: PriceMove[] = []
  let not_measured = 0
  for (let i = 1; i < runs.length; i++) {
    const a = runs[i - 1], b = runs[i], end = runs[i + 1]?.from ?? today
    const weeks = Math.min(WEEKS_MAX, Math.floor(gap(a.from, b.from) / 7), Math.floor(gap(b.from, end) / 7))
    if (weeks < WEEKS_MIN) { not_measured++; continue }
    const side = (from: string) => { let u = 0, d = 0, s = 0; for (let n = 0; n < weeks * 7; n++) { const day = addDaysYmd(from, n), o = open.get(day); if (o === undefined) continue; d++; s += o; u += units.get(day) ?? 0 } return { u, d, s } }
    const x = side(addDaysYmd(b.from, -weeks * 7)), y = side(b.from)
    if (x.d < weeks * 3 || y.d < weeks * 3 || x.u < ENOUGH_SOLD) { not_measured++; continue }
    const before = x.u / x.d, after = y.u / y.d
    moves.push({ on: b.from, from: a.price, to: b.price, price_pct: r1(pct(a.price, b.price)), before: r1(before), after: r1(after), qty_pct: r1(pct(before, after)), weeks, shop_pct: x.s ? r1(pct(x.s / x.d, y.s / y.d)) : null })
  }
  const each = moves.map(m => m.qty_pct / m.price_pct).sort((a, b) => a - b), mid = each.length % 2 ? each[(each.length - 1) / 2] : (each[each.length / 2 - 1] + each[each.length / 2]) / 2
  return { moves: moves.reverse(), not_measured, per_pct: each.length >= ENOUGH_MOVES ? { mid: r2(mid), low: r2(each[0]), high: r2(each[each.length - 1]) } : null, largest_pct: Math.max(0, ...moves.map(m => Math.abs(m.price_pct))) }
}

const way = (n: number) => (Math.abs(n) < 1 ? 'about the same' : `${Math.abs(n).toFixed(0)}% ${n > 0 ? 'more' : 'less'}`)
/** The sentence above the list. `to` = the price being thought about. */
export function moveWords(m: PriceMoves, now: number | null, to: number | null): string {
  const n = m.moves.length
  if (!n) return m.not_measured ? `This price has changed before, but with too few sold or too little time on one side to tell what it did. Aria cannot say what a new price would do.` : 'No past price change for this item in the last year, so Aria cannot say what a new price would do.'
  if (!m.per_pct) return `${n === 1 ? 'One past price change' : `${n} past price changes`} to go by. That is too few to say what a new price would do. Here is what happened.`
  if (now === null || to === null || now <= 0 || to <= 0 || Math.abs(pct(now, to)) < 0.5) return `From ${n} past price changes: type a new price to see what they point to.`
  const p = pct(now, to), ends = [m.per_pct.low * p, m.per_pct.high * p].sort((a, b) => a - b)
  return `That is ${Math.abs(p).toFixed(0)}% ${p > 0 ? 'up' : 'down'}. Going by your ${n} past price changes, you would sell ${way(m.per_pct.mid * p)}: between ${way(ends[0])} and ${way(ends[1])}.` + (Math.abs(p) > m.largest_pct * 1.25 ? ` It is a bigger change than any you have made (${m.largest_pct.toFixed(0)}%), so this may not hold.` : '') + ' Other things changed in those weeks too.'
}
