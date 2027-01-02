import type { StocktakeLine } from './stocktake'

export interface StocktakePageItem {
  /** The product id: one line per product, whether or not it has been counted yet. */
  id: string
  product_id: string
  product_name: string
  expected_qty: number
  counted_qty: number | null
  variance: number | null
  /** M127 — who counted it and when, so two people on two screens can share one count. */
  counted_by?: string | null
  counted_at?: string | null
  /** INV-STOCK-BASELINE — nobody has ever counted it: the expected figure is a guess. */
  never_counted?: boolean
  /** Counted now for the first time ever: a difference is where the record starts, not something short or over. */
  first_count?: boolean
}

/** The list the dashboard counts from: every tracked product, with the counts already saved on top. A product counted and
 *  since switched off is kept. Expected stock on a counted line is what it was WHEN it was counted, not now. */
export function mergeStocktakeItems(lines: StocktakeLine[], products: Array<{ id: string; name: string | null }>, onHand: Map<string, number>, more?: { names: Map<string, string>; counted: Set<string>; before?: Set<string> }): StocktakePageItem[] {
  const counted = new Map(lines.map(l => [l.product_id, l]))
  const of = (id: string, name: string | null): StocktakePageItem => {
    const l = counted.get(id)
    return { id, product_id: id, product_name: name ?? l?.product_name ?? 'Unnamed product', expected_qty: l ? l.expected_qty : onHand.get(id) ?? 0, counted_qty: l?.counted_qty ?? null, variance: l?.variance_qty ?? null,
      ...(more ? { counted_by: l?.counted_by ? more.names.get(l.counted_by) ?? null : null, counted_at: l?.counted_at ?? null, never_counted: !more.counted.has(id), ...(more.before && l?.counted_qty != null ? { first_count: !more.before.has(id) } : {}) } : {}) }
  }
  const listed = new Set(products.map(p => p.id))
  return [...products.map(p => of(p.id, p.name)), ...lines.filter(l => !listed.has(l.product_id)).map(l => of(l.product_id, l.product_name))]
}

export interface CountDone { counted?: number; variances?: number; reviews_raised?: number; reviews_failed?: number; applied?: number; first_counts?: number }
export const many = (n: number, one: string, more = one + 's') => `${n} ${n === 1 ? one : more}`

/** What the count did, in words. */
export function doneWords(d: CountDone): string {
  const out = [`The count is finished. ${many(d.counted ?? 0, 'product')} counted.`]
  if (!d.variances) out.push('Everything matched the record.')
  else {
    if (d.applied) out.push(`${many(d.applied, 'small difference')} changed in stock.`)
    if (d.reviews_raised) out.push(`${many(d.reviews_raised, 'difference')} waiting for you to approve before stock changes.`)
    if (d.first_counts) out.push(`${many(d.first_counts, 'product')} counted for the first time: that is the starting point, not a loss.`)
  }
  if (d.reviews_failed) out.push(`${many(d.reviews_failed, 'difference')} could not be written down. Count ${d.reviews_failed === 1 ? 'it' : 'them'} again.`)
  return out.join(' ')
}
