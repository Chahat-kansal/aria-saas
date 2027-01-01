import type { SupabaseClient } from '@supabase/supabase-js'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { caseSize, unitCostOf, type OrderLineFigures } from '@/lib/orders/case-lines'
import { createDecision } from '@/lib/decisions/createDecision'
import { costFell, marginOf, type CostFell, type Receipt } from '@/lib/pos/cost-fell'

export const COST_FELL_KIND = 'cost_fell_price_same'
const DAY = 86_400_000
type Row = Record<string, unknown>
const stop = <T,>(r: { data: T | null; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`[cost-fell] ${what}: ${r.error.message}`); return (r.data ?? []) as T }

/** What was paid for each item on received orders, per single unit, over the last 180 days. Both order-line tables are in use. */
export async function readReceipts(db: SupabaseClient, businessId: string, productId?: string): Promise<Map<string, Receipt[]>> {
  const since = new Date(Date.now() - 180 * DAY).toISOString()
  const orders = stop(await allRows(db.from('pos_purchase_orders').select('id, received_at').eq('business_id', businessId).eq('status', 'received').gte('received_at', since).order('id')), 'orders') as Row[]
  const out = new Map<string, Receipt[]>()
  if (orders.length === 0) return out
  const when = new Map(orders.map(o => [String(o.id), String(o.received_at)])), ids = [...when.keys()]
  const [items, lines] = await Promise.all([
    allRowsFor(ids, some => { const q = db.from('pos_purchase_order_items').select('id, order_id, product_id, unit_cost, quantity_received').in('order_id', some); return (productId ? q.eq('product_id', productId) : q).order('id') }),
    allRowsFor(ids, some => { const q = db.from('pos_purchase_order_lines').select('id, order_id, product_id, unit, quantity_cases, quantity_items, quantity, unit_cost, total_cost, confirmed_price, last_purchase_price').in('order_id', some); return (productId ? q.eq('product_id', productId) : q).order('id') }),
  ])
  const add = (p: unknown, order: unknown, cost: number | null) => { if (p && cost && cost > 0) { const k = String(p); out.set(k, [...(out.get(k) ?? []), { at: when.get(String(order))!, cost }]) } }
  for (const i of stop(items, 'order items') as Row[]) if (Number(i.quantity_received) > 0) add(i.product_id, i.order_id, Number(i.unit_cost) || null)
  const own = stop(lines, 'order lines') as Array<Row & OrderLineFigures>
  // `last_purchase_price` on a line is an older figure, not what this delivery cost.
  const paid = own.filter(l => Number(l.unit_cost) > 0 || Number(l.confirmed_price) > 0)
  if (paid.length > 0) {
    const packs = stop(await allRowsFor([...new Set(paid.map(l => l.product_id).filter(Boolean))], some => db.from('pos_products').select('id, unit, case_quantity, purchase_uom, purchase_uom_qty, sell_uom, items_per_case').eq('business_id', businessId).in('id', some).order('id')), 'packs') as Row[]
    const size = new Map(packs.map(p => [String(p.id), caseSize(p as never)]))
    for (const l of paid) add(l.product_id, l.order_id, unitCostOf({ ...l, last_purchase_price: null }, size.get(String(l.product_id)) ?? null))
  }
  return out
}

/** The last plain sale before a moment: one of the item itself, no options, nothing off. */
export async function soldBefore(db: SupabaseClient, businessId: string, productId: string, at: string): Promise<{ at: string; price: number } | null> {
  const rows = stop(await db.from('pos_sale_items').select('unit_price, created_at, discount_percent, modifiers, variant_id, price_override_reason, price_overridden').eq('business_id', businessId).eq('product_id', productId).lte('created_at', at).order('created_at', { ascending: false }).limit(40), 'sales') as Row[]
  const plain = rows.find(r => !(Number(r.discount_percent) > 0) && !r.variant_id && !r.price_override_reason && !r.price_overridden && !(Array.isArray(r.modifiers) && r.modifiers.length > 0) && Number(r.unit_price) > 0)
  return plain ? { at: String(plain.created_at), price: Number(plain.unit_price) } : null
}
export async function costFellFor(db: SupabaseClient, businessId: string, product: { id: string; price: number }, receipts: Receipt[] | undefined): Promise<CostFell | null> {
  const first = costFell(receipts ?? [], product.price, null)
  return first ? costFell(receipts!, product.price, await soldBefore(db, businessId, product.id, first.at)) : null
}

/** One card for cheaper deliveries of the last 14 days whose price is the same as before. Aria changes nothing. */
export async function runCostFell(db: SupabaseClient, businessId: string): Promise<{ items: number; decisionId: string | null }> {
  const receipts = await readReceipts(db, businessId), fresh = Date.now() - 14 * DAY
  const ids = [...receipts].filter(([, r]) => { const f = costFell(r, 1, null); return f && Date.parse(f.at) >= fresh }).map(([id]) => id)
  if (ids.length === 0) return { items: 0, decisionId: null }
  const products = stop(await allRowsFor(ids, some => db.from('pos_products').select('id, name, price').eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).in('id', some).order('id')), 'products') as Row[]
  const found: Array<{ id: string; name: string; price: number; fell: CostFell }> = []
  for (const p of products) { const item = { id: String(p.id), price: Number(p.price) || 0 }; const fell = await costFellFor(db, businessId, item, receipts.get(item.id)); if (fell?.price === 'same') found.push({ ...item, name: String(p.name), fell }) }
  const raised = new Set((stop(await allRows(db.from('aria_autopilot_actions').select('id, action_data').eq('business_id', businessId).eq('kind', COST_FELL_KIND).gte('created_at', new Date(Date.now() - 30 * DAY).toISOString()).order('id')), 'earlier cards') as Row[]).flatMap(r => ((r.action_data as { keys?: string[] } | null)?.keys ?? [])))
  const now = found.filter(f => !raised.has(`${f.id}:${f.fell.at}`)).sort((a, b) => (b.fell.from - b.fell.to) - (a.fell.from - a.fell.to))
  if (now.length === 0) return { items: 0, decisionId: null }
  const line = (f: (typeof now)[number]) => `${f.name}: cost A$${f.fell.from.toFixed(2)} to A$${f.fell.to.toFixed(2)}, price still A$${f.price.toFixed(2)} (you keep ${marginOf(f.price, f.fell.from)}% before, ${marginOf(f.price, f.fell.to)}% now)`
  const decisionId = await createDecision({
    business_id: businessId, domain: 'money', kind: COST_FELL_KIND,
    title: now.length === 1 ? `Your cost of ${now[0].name} fell. Your price has not moved.` : `Your cost fell on ${now.length} items. Your prices have not moved.`,
    subtitle: now.slice(0, 5).map(line).join('. ') + (now.length > 5 ? `. And ${now.length - 5} more.` : '.'),
    payload: { type: COST_FELL_KIND, keys: now.map(f => `${f.id}:${f.fell.at}`), items: now.slice(0, 50) },
    aria_reason: 'From your last two deliveries at different costs, and the price on your last sale before the cheaper one. You may keep the difference, or lower the price. Nothing changes unless you change it.',
    priority: 'routine', category: 'pricing', agent_type: 'cost_fell',
  } as Parameters<typeof createDecision>[0])
  return { items: now.length, decisionId }
}
