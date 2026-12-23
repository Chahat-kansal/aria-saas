import { isUnavailable } from '@/lib/products/availability'

/**
 * POS-1 — what this shop's customers really buy together, counted from completed sales. No model, no guess:
 * a pair is only offered when it has happened often enough to mean something, and the counts are what is shown.
 */
export interface Together { /** Sales with this item. */ sales: number; with: Array<{ id: string; together: number }> }
export const MIN_SALES = 20
export const MIN_TOGETHER = 5
export const MIN_SHARE = 0.1
/** Must happen this much more often than the other item's own popularity explains: everyone buys a flat white. */
export const MIN_LIFT = 1.2

/** One array of product ids per sale. */
export function boughtTogether(sales: string[][]): Record<string, Together> {
  const n = new Map<string, number>(), pair = new Map<string, Map<string, number>>()
  for (const s of sales) {
    const ids = Array.from(new Set(s))
    for (const a of ids) {
      n.set(a, (n.get(a) ?? 0) + 1)
      for (const b of ids) if (a !== b) { const m = pair.get(a) ?? new Map<string, number>(); m.set(b, (m.get(b) ?? 0) + 1); pair.set(a, m) }
    }
  }
  const out: Record<string, Together> = {}
  pair.forEach((m, a) => {
    const of = n.get(a) ?? 0
    if (of < MIN_SALES) return
    const good = Array.from(m, ([id, together]) => ({ id, together }))
      .filter(x => x.together >= MIN_TOGETHER && x.together / of >= MIN_SHARE && (x.together / of) / ((n.get(x.id) ?? 1) / sales.length) >= MIN_LIFT)
      .sort((x, y) => y.together - x.together || x.id.localeCompare(y.id)).slice(0, 8)
    if (good.length) out[a] = { sales: of, with: good }
  })
  return out
}

export interface CardProduct { id: string; name: string; price: number; is_active?: boolean | null; status?: string | null; stock_quantity?: number | null; track_stock?: boolean | null; track_inventory?: boolean | null }
export interface Offer<P extends CardProduct> { product: P; because: string; together: number; sales: number }

/** The strongest pair for this cart that can be sold right now: listed, priced, in stock and not in the cart already. */
export function offerFor<P extends CardProduct>(cart: Array<{ product_id?: string; name: string }>, by: Record<string, Together>, products: P[]): Offer<P> | null {
  const inCart = new Set(cart.map(c => c.product_id)), byId = new Map(products.map(p => [p.id, p]))
  let best: Offer<P> | null = null
  for (const c of cart) {
    const t = c.product_id ? by[c.product_id] : undefined
    for (const w of t?.with ?? []) {
      const p = byId.get(w.id)
      if (!p || inCart.has(p.id) || p.is_active === false || p.status === 'draft' || isUnavailable(p) || !(Number(p.price) > 0)) continue
      if (!best || w.together / t!.sales > best.together / best.sales) best = { product: p, because: byId.get(c.product_id!)?.name ?? c.name, together: w.together, sales: t!.sales }
      break // the rest for this item are weaker
    }
  }
  return best
}
