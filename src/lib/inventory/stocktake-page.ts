import type { StocktakeLine } from './stocktake'

export interface StocktakePageItem {
  /** The product id: one line per product, whether or not it has been counted yet. */
  id: string
  product_id: string
  product_name: string
  expected_qty: number
  counted_qty: number | null
  variance: number | null
}

/** The list the dashboard counts from: every tracked product, with the counts already saved on top. A product counted and
 *  since switched off is kept. Expected stock on a counted line is what it was WHEN it was counted, not now. */
export function mergeStocktakeItems(lines: StocktakeLine[], products: Array<{ id: string; name: string | null }>, onHand: Map<string, number>): StocktakePageItem[] {
  const counted = new Map(lines.map(l => [l.product_id, l]))
  const of = (id: string, name: string | null): StocktakePageItem => {
    const l = counted.get(id)
    return { id, product_id: id, product_name: name ?? l?.product_name ?? 'Unnamed product', expected_qty: l ? l.expected_qty : onHand.get(id) ?? 0, counted_qty: l?.counted_qty ?? null, variance: l?.variance_qty ?? null }
  }
  const listed = new Set(products.map(p => p.id))
  return [...products.map(p => of(p.id, p.name)), ...lines.filter(l => !listed.has(l.product_id)).map(l => of(l.product_id, l.product_name))]
}
