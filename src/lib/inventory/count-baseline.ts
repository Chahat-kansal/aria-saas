import type { SupabaseClient } from '@supabase/supabase-js'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { isStockTracked, type StockFlags } from '@/lib/products/availability'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * INV-STOCK-BASELINE — has anyone ever counted this product?
 *
 * Until they have, its stock figure is an assumption: what was typed or imported, less what the till sold. Aria may still show it, and must
 * say "never counted" beside it, and never turns it into an order or a loss. The fact is pos_outlet_inventory.last_counted_at, which every
 * count writes (stocktake.ts, in the same step as the count line). No new column.
 */
export const NEVER_COUNTED = 'never counted'
export const GUESS_NOTE = 'never counted, so the stock figure is a guess. Count it first.'

/** When each product was last counted in this shop. A product that is not in the map, or is null, was never counted. Throws when it cannot look. */
export async function lastCounted(sb: SupabaseClient, businessId: string, outletId?: string | null, only?: string[]): Promise<Map<string, string | null>> {
  const shop: Record<string, string> = outletId ? { business_id: businessId, outlet_id: outletId } : { business_id: businessId }
  const { data, error } = only ? await allRowsFor(only, some => sb.from('pos_outlet_inventory').select('id, product_id, last_counted_at').match(shop).in('product_id', some).order('id'))
    : await allRows(sb.from('pos_outlet_inventory').select('id, product_id, last_counted_at').match(shop).order('id'))
  if (error) throw new Error('when products were last counted could not be read: ' + error.message)
  const out = new Map<string, string | null>()
  for (const r of (data ?? []) as Array<{ product_id: string; last_counted_at: string | null }>) {
    const was = out.get(r.product_id) ?? null, at = r.last_counted_at ?? null
    out.set(r.product_id, was && at ? (was > at ? was : at) : was ?? at)
  }
  return out
}

/** For advice that must not stop when this cannot be read: then nothing is taken as counted, so nothing is stated as fact. */
export async function countedOrNone(sb: SupabaseClient, businessId: string, outletId?: string | null, only?: string[]): Promise<Set<string>> {
  try { return new Set([...(await lastCounted(sb, businessId, outletId, only))].filter(([, at]) => at).map(([id]) => id)) }
  catch (e) { console.error('[count-baseline]', (e as Error).message); return new Set() }
}

export interface Baseline { outlet_id: string | null; total: number; counted: number; never: Array<{ id: string; name: string }> }

/** How far the first count has come: every product that is counted stock, and which of them nobody has counted yet. */
export async function countBaseline(sb: SupabaseClient, businessId: string, outletIdIn?: string | null): Promise<Baseline> {
  const outlet_id = await resolveOutletId(sb, businessId, outletIdIn)
  const [at, prods] = await Promise.all([
    lastCounted(sb, businessId, outlet_id),
    allRows(sb.from('pos_products').select('id, name, track_stock, track_inventory').eq('business_id', businessId).is('deleted_at', null).eq('is_active', true).order('name').order('id')),
  ])
  if (prods.error) throw new Error('products could not be read: ' + prods.error.message)
  const stock = ((prods.data ?? []) as Array<StockFlags & { id: string; name: string | null }>).filter(isStockTracked)
  const never = stock.filter(p => !at.get(p.id)).map(p => ({ id: p.id, name: p.name ?? 'Unnamed product' }))
  return { outlet_id, total: stock.length, counted: stock.length - never.length, never }
}

/** Of these products, which had been counted in this shop before this count? The others' difference is where the record starts, not a loss. */
export async function countedBefore(sb: SupabaseClient, businessId: string, outletId: string | null, sessionId: string, productIds: string[]): Promise<Set<string>> {
  if (!productIds.length) return new Set()
  const { data, error } = await allRowsFor(productIds, some => {
    let q = sb.from('pos_stock_take_items').select('id, product_id, pos_stock_takes!inner(business_id, outlet_id)')
      .eq('pos_stock_takes.business_id', businessId).neq('stock_take_id', sessionId).not('counted_qty', 'is', null).in('product_id', some)
    if (outletId) q = q.eq('pos_stock_takes.outlet_id', outletId)
    return q.order('id')
  })
  if (error) throw new Error('earlier counts could not be read: ' + error.message)
  return new Set(((data ?? []) as Array<{ product_id: string }>).map(r => r.product_id))
}

/**
 * After a count is accepted the till has to sell from it. The till refuses a sale on pos_products.stock_quantity, which a count never
 * touched: count 12 of something the record had at 0, and the till still said there was none. That figure is the total of all shops.
 */
export async function syncTillStock(businessId: string, productIds: string[]): Promise<void> {
  if (!productIds.length) return
  const ids = [...new Set(productIds)]
  const [inv, prods] = await Promise.all([
    allRowsFor(ids, some => supabaseAdmin.from('pos_outlet_inventory').select('id, product_id, items_on_hand').eq('business_id', businessId).in('product_id', some).order('id')),
    allRowsFor(ids, some => supabaseAdmin.from('pos_products').select('id, stock_quantity').eq('business_id', businessId).in('id', some).order('id')),
  ])
  if (inv.error || prods.error) { console.error('[count-baseline] the till figure was not brought up to date:', (inv.error ?? prods.error)!.message); return }
  const total = new Map<string, number>()
  for (const r of (inv.data ?? []) as Array<{ product_id: string; items_on_hand: number | null }>) total.set(r.product_id, (total.get(r.product_id) ?? 0) + (Number(r.items_on_hand) || 0))
  for (const p of (prods.data ?? []) as Array<{ id: string; stock_quantity: number | null }>) {
    const now = total.get(p.id)
    if (now == null || Number(p.stock_quantity) === now) continue
    const { error } = await supabaseAdmin.rpc('set_numeric', { p_table: 'pos_products', p_id: p.id, p_column: 'stock_quantity', p_value: now })
    if (error) console.error('[count-baseline] the till figure was not brought up to date:', p.id, error.message)
  }
}
