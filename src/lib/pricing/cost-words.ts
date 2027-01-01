import type { SupabaseClient } from '@supabase/supabase-js'
import { COST_SOURCE_LABEL, resolveCostBatch, type ResolvedCost } from '@/lib/inventory/resolve-cost'
import { explicitPriceFor } from '@/lib/aria/compute/surcharge-policy'
import { allRows, allRowsFor } from '@/lib/pos/read-all'

/**
 * What an approval says about a new price BEFORE the press. Aria used to lift an approved price to the cost without a word. Now the price shown is the price set:
 * below cost is said, with by how much; a cost that is missing or made up (resolveCost answers unknown for both) is said too. Null = at or above cost, nothing to say.
 */
const d = (n: number) => '$' + n.toFixed(2)
export function costWords(price: number, cost: ResolvedCost | undefined | null): string | null {
  if (!(price > 0)) return null
  if (cost?.cost == null) return `There is no real cost on file, so Aria cannot say if ${d(price)} is below cost. ${d(price)} is what will be set.`
  const under = Math.round((cost.cost - price) * 100) / 100
  return under > 0 ? `Below cost: ${d(price)} is ${d(under)} less than it costs you (${d(cost.cost)}, ${COST_SOURCE_LABEL[cost.source]}). ${d(price)} is what will be set.` : null
}

export type PriceChange = 'set' | 'increase_pct' | 'decrease_pct' | 'increase_abs' | 'decrease_abs'
/** The one sum for a changed price. Null = not a price anybody can be charged. */
export function changedPrice(now: number, type: unknown, value: unknown): number | null {
  const v = Number(value), to = type === 'set' ? v : type === 'increase_pct' ? now * (1 + v / 100) : type === 'decrease_pct' ? now * (1 - v / 100) : type === 'increase_abs' ? now + v : type === 'decrease_abs' ? now - v : now
  const r = Math.round(to * 100) / 100
  return Number.isFinite(r) && r > 0 ? r : null
}

/** Lines for a proposal that changes many prices at once. */
export async function bulkCostLines(db: SupabaseClient, businessId: string, p: Record<string, unknown>): Promise<string[]> {
  const lines = Array.isArray(p.lines) ? p.lines as Array<{ product_id: string; to: number }> : []
  const which = { ...(p.category ? { category: String(p.category) } : {}), ...(p.brand ? { brand: String(p.brand) } : {}) }
  const { data, error } = lines.length
    ? await allRowsFor(lines.map(l => l.product_id), some => db.from('pos_products').select('id, name, price').eq('business_id', businessId).eq('is_active', true).in('id', some).order('id'))
    : await allRows(db.from('pos_products').select('id, name, price').eq('business_id', businessId).eq('is_active', true).match(which).order('id'))
  if (error) return ['Aria could not check these prices against cost just now.']
  const rows = (data ?? []) as Array<{ id: string; name: string; price: number | null }>
  if (!rows.length) return []
  const costs = await resolveCostBatch(db, businessId, null, rows.map(r => r.id))
  const below: string[] = []; let unknown = 0
  for (const r of rows) {
    const to = lines.length ? explicitPriceFor(lines, r.id) : changedPrice(Number(r.price) || 0, p.price_change_type, p.price_change_value)
    if (to === null) continue
    const c = costs.get(r.id)
    if (c?.cost == null) unknown++
    else { const w = costWords(to, c); if (w) below.push(`${r.name}. ${w}`) }
  }
  return [...below.slice(0, 5), ...(below.length > 5 ? [`${below.length - 5} more would also be below cost.`] : []), ...(unknown ? [`${unknown} ${unknown === 1 ? 'item has' : 'items have'} no real cost on file, so Aria cannot say if ${unknown === 1 ? 'it is' : 'they are'} below cost.`] : [])]
}
