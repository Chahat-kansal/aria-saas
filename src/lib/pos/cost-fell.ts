/**
 * M108c — what an item cost went down, and the price stayed where it was. Pure. Every figure is one that was recorded: two deliveries,
 * and a sale from before the cheaper one. Without all three it is unknown, and nobody is told anything.
 */
import { CREEP_BAND_PCT } from '@/lib/inventory/invoice-price-creep'

export interface Receipt { at: string; cost: number }
export interface CostFell {
  from: number; to: number; at: string; was_at: string
  /** same: an earlier sale was at today's price. moved: it was not. unknown: no earlier sale to compare with. */
  price: 'same' | 'moved' | 'unknown'
  sold_at: string | null
}
export function costFell(receipts: Receipt[], priceNow: number, soldBefore: { at: string; price: number } | null): CostFell | null {
  const r = receipts.filter(x => x.cost > 0 && !Number.isNaN(Date.parse(x.at))).sort((a, b) => a.at.localeCompare(b.at))
  const last = r[r.length - 1]; if (!last) return null
  const before = [...r].reverse().find(x => x.at < last.at && Math.abs(x.cost - last.cost) > 0.0049)
  if (!before || last.cost > before.cost * (1 - CREEP_BAND_PCT / 100)) return null
  // The first delivery at the new cost is when it fell, not the newest one.
  const since = r.find(x => x.at > before.at)!
  return { from: before.cost, to: last.cost, at: since.at, was_at: before.at, price: !soldBefore ? 'unknown' : Math.abs(soldBefore.price - priceNow) < 0.005 ? 'same' : 'moved', sold_at: soldBefore?.at ?? null }
}
/** Percent of the price kept after the cost. Null when the cost is not known. GST is left in, as on the product page. */
export const marginOf = (price: number, cost: number | null): number | null => (cost !== null && cost > 0 && price > 0 ? Math.round(((price - cost) / price) * 1000) / 10 : null)
