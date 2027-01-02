import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { looksBackCalculatedCost, resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { saleGstOf } from '@/lib/pos/sales-stats'
import { toAESTEnd, toAESTStart } from '@/lib/date-au'

/**
 * V14 — food cost for a stretch of days: what the things sold cost, as a share of what they sold for before GST. Completed sales only.
 * A cost that is exactly 40% of the price was worked back from the price, not paid, so it counts as no cost. Under ENOUGH of the takings covered by a
 * real cost there is no figure: a percentage of the half we can see is not the shop's food cost.
 */
export const ENOUGH = 0.8
export interface SoldItem { product_id: string | null; name: string; qty: number; net: number }
export interface ItemCost { product_id: string; name: string; qty: number; net: number; cost: number }
export interface FoodCost { pct: number | null; covered: number | null; items: ItemCost[]; why: string | null }

/** Pure. */
export function foodCost(sold: SoldItem[], costOf: (id: string) => number | null): FoodCost {
  const by = new Map<string, ItemCost>(); let net = 0, known = 0, cost = 0
  for (const s of sold) {
    net += s.net
    const c = s.product_id ? costOf(s.product_id) : null
    if (!s.product_id || c === null) continue
    known += s.net; cost += c * s.qty
    const x = by.get(s.product_id) ?? { product_id: s.product_id, name: s.name, qty: 0, net: 0, cost: 0 }
    x.qty += s.qty; x.net += s.net; x.cost += c * s.qty; by.set(s.product_id, x)
  }
  if (net <= 0) return { pct: null, covered: null, items: [], why: 'nothing was sold in those days' }
  const covered = known / net, items = [...by.values()].sort((a, b) => b.cost - a.cost)
  if (covered < ENOUGH) return { pct: null, covered, items, why: `only ${Math.round(covered * 100)}% of what was sold has a real cost on file, and it needs ${ENOUGH * 100}%. Add what you pay for the rest on their product pages` }
  return { pct: Math.round((cost / known) * 1000) / 10, covered, items, why: null }
}

/** One reading for several stretches of days, so a week and the weeks before it come from the same costs. A failed read throws. */
export async function readFoodCost(businessId: string, spans: Array<[string, string]>, tz: string | null): Promise<FoodCost[]> {
  type Line = { product_id: string | null; product_name: string | null; quantity: number | null; returned_quantity: number | null; line_total: number | null; pos_sales: { created_at: string; total_amount: number | null; tax_total: number | null; tax_amount: number | null } | null }
  const [costs, products] = await Promise.all([
    resolveCostBatch(supabaseAdmin, businessId, null),
    allRows<{ id: string; price: number | null }>(supabaseAdmin.from('pos_products').select('id, price').eq('business_id', businessId).order('id')),
  ])
  if (products.error) throw new Error('products not read: ' + products.error.message)
  const price = new Map((products.data ?? []).map(p => [p.id, p.price]))
  const costOf = (id: string) => { const c = costs.get(id); return !c || c.cost === null || (c.source === 'catalogue' && looksBackCalculatedCost(price.get(id), c.cost)) ? null : c.cost }
  return Promise.all(spans.map(async ([from, to]) => {
    const { data, error } = await allRows<Line>(supabaseAdmin.from('pos_sale_items').select('id, product_id, product_name, quantity, returned_quantity, line_total, pos_sales!inner(created_at, status, business_id, total_amount, tax_total, tax_amount)')
      .eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', toAESTStart(from, tz)).lte('pos_sales.created_at', toAESTEnd(to, tz)).order('id') as never)
    if (error) throw new Error('sale lines not read: ' + error.message)
    return foodCost((data ?? []).flatMap(l => {
      const qty = Number(l.quantity) || 0, kept = Math.max(0, qty - (Number(l.returned_quantity) || 0)), total = Number(l.pos_sales?.total_amount) || 0, gst = Number(saleGstOf(l.pos_sales as never)) || 0
      return kept && qty ? [{ product_id: l.product_id, name: l.product_name ?? 'An item', qty: kept, net: (Number(l.line_total) || 0) * (kept / qty) * (total > 0 ? 1 - gst / total : 1) }] : []
    }), costOf)
  }))
}
