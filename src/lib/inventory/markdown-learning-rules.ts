/** BEAT-THEM-1 — the smallest discount that has really cleared an item before, and never one that goes under the owner's lowest margin. Pure, no AI: every figure is counted. */
import type { Mark } from './markdown-steps'
export interface MarkdownDay { product_id: string; date: string; /** Percent off, to the nearest 5. */ pct: number; sold: number; wasted: number }
export interface LearningDoc { /** The least share of the price (without GST) that must be left after the cost. null = the owner has not chosen, so nothing is learned. */ floor_pct: number | null; /** What staff say they have marked down today. */ marks: Mark[] }
export const normaliseLearning = (raw: unknown): LearningDoc => { const f = (raw as LearningDoc | null)?.floor_pct, m = (raw as LearningDoc | null)?.marks; return { marks: Array.isArray(m) ? m.filter(x => x && typeof x.product_id === 'string' && typeof x.date === 'string' && Number(x.pct) > 0 && Number.isFinite(x.minute)) : [], floor_pct: typeof f === 'number' && Number.isFinite(f) && f >= 0 && f <= 90 ? f : null } }
/** A discount counts once it was tried on this many days, and if nothing was thrown out on this share of them. */
export const MIN_TRIES = 3, CLEARS = 0.8
/** A shop that seldom records waste looks like one where everything sells. */
export const MIN_WASTE_DAYS = 5
export const nearest5 = (n: number) => Math.round(n / 5) * 5

export type Basis = 'learned' | 'rule' | 'floor'
export interface Suggested { pct: number; basis: Basis; why: string }
export interface Item { rulePct: number; price: number; cost: number | null; gstFree: boolean; minPrice: number | null }
/** The most that can come off before the price goes under the floor. null = the cost is not known, so nobody can say. */
export function mostOff(i: Item, floorPct: number): number | null {
  if (!(i.price > 0) || i.cost === null) return null
  const lowest = Math.max((i.cost / (1 - floorPct / 100)) * (i.gstFree ? 1 : 1.1), i.minPrice ?? 0)
  return Math.max(0, Math.floor((1 - lowest / i.price) * 100 + 1e-9))
}
export function suggestDiscount(i: Item, days: MarkdownDay[], o: { floorPct: number | null; wasteDays: number }): Suggested {
  const usual = (why: string): Suggested => ({ pct: i.rulePct, basis: 'rule', why })
  if (o.floorPct === null) return usual('Your own rule. Choose a lowest margin and Aria will learn from what sells.')
  const most = mostOff(i, o.floorPct); if (most === null) return usual('Your own rule. The cost of this item is not known, so your lowest margin could not be checked.')
  const tries = new Map<number, { n: number; clear: number }>()
  for (const d of days) { const t = tries.get(d.pct) ?? { n: 0, clear: 0 }; t.n++; if (d.wasted <= 0) t.clear++; tries.set(d.pct, t) }
  const works = (t: { n: number; clear: number }) => t.n >= MIN_TRIES && t.clear / t.n >= CLEARS, rule = tries.get(nearest5(i.rulePct)), best = [...tries].filter(([p, t]) => p > 0 && works(t)).sort((a, b) => a[0] - b[0])[0]
  let s: Suggested
  if (o.wasteDays < MIN_WASTE_DAYS) s = usual('Your own rule. Aria learns this once what is thrown out is recorded on more days.')
  else if (best && best[0] < i.rulePct) s = { pct: best[0], basis: 'learned', why: `${best[0]}% was enough on ${best[1].clear} of ${best[1].n} days: none of it was thrown out.` }
  // More than the owner's own rule is only worth saying when that rule was tried and did not do it.
  else if (best && best[0] > i.rulePct && rule && rule.n >= MIN_TRIES && !works(rule)) s = { pct: best[0], basis: 'learned', why: `${nearest5(i.rulePct)}% left some over on ${rule.n - rule.clear} of ${rule.n} days. ${best[0]}% cleared it on ${best[1].clear} of ${best[1].n}.` }
  else if (best) s = usual(`Your own rule. It cleared this item on ${best[1].clear} of ${best[1].n} days.`)
  else { const n = days.length; s = usual(n ? `Your own rule. Aria has ${n} ${n === 1 ? 'day' : 'days'} of markdowns on this item, which is too few or too mixed to suggest better.` : 'Your own rule. This item has not been marked down before.') }
  return s.pct > most ? { pct: most, basis: 'floor', why: most ? `${most}% is the most that keeps your lowest margin of ${o.floorPct}%.` : `Any discount would go under your lowest margin of ${o.floorPct}%.` } : s
}

export interface SoldLine { product_id: string | null; quantity: number | null; unit_price: number | null; original_unit_price: number | null; discount_percent: number | null; line_total: number | null; date: string; minute: number }
const offOf = (l: SoldLine) => { const d = Number(l.discount_percent) || 0, was = Number(l.original_unit_price) || 0, now = Number(l.unit_price) || 0; return d > 0 ? d : was > 0 && now > 0 && now < was ? (1 - now / was) * 100 : 0 }
/** Discounted sales after the rule's time, a day at a time, beside what was thrown out that day or the next. The deepest discount of the day is the one that is judged. */
export function markdownDays(lines: SoldLine[], waste: Array<{ product_id: string | null; quantity: number | null; date: string }>, from: (productId: string) => number, nextDay: (d: string) => string): MarkdownDay[] {
  const thrown = new Map<string, number>(); for (const w of waste) if (w.product_id) { const k = w.product_id + '|' + w.date; thrown.set(k, (thrown.get(k) ?? 0) + (Number(w.quantity) || 0)) }
  const days = new Map<string, MarkdownDay>()
  for (const l of lines) {
    const off = offOf(l), n = Number(l.quantity) || 0; if (!l.product_id || off <= 0 || n <= 0 || l.minute < from(l.product_id)) continue
    const k = l.product_id + '|' + l.date, d = days.get(k) ?? { product_id: l.product_id, date: l.date, pct: 0, sold: 0, wasted: (thrown.get(k) ?? 0) + (thrown.get(l.product_id + '|' + nextDay(l.date)) ?? 0) }
    d.sold += n; d.pct = Math.max(d.pct, nearest5(off)); days.set(k, d)
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
}
export interface LastNight { product_id: string; name: string; pct: number; sold: number; wasted: number; taken: number; /** Left after the cost, without GST. null = the cost is not known. */ kept: number | null }
