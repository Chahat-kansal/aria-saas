// TILL-EIGHT-1 — what a phone stock session (count / receive) does to stock.
// It used to write pos_products.stock_quantity only, a copy nothing sells from: a count never reached the real figure
// (pos_outlet_inventory.items_on_hand), and a delivery was added to that copy twice. A count now goes through the
// stocktake engine (small differences apply, big ones wait for the owner); a delivery goes through adjustOutletStock.
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { adjustOutletStock, resolveOutletId } from '@/lib/inventory/outlet-stock'
import { countStocktakeLine, openStocktake, submitStocktake } from '@/lib/inventory/stocktake'

export interface MobileLine { product_id: string; product_name: string; qty: number }
export interface MobileResult { applied: number; review: number; failed: string[] }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * One line per product. The screens list the newest scan first: for a delivery every scan adds up, for a count the
 * newest scan is the count. A barcode nobody has set up as a product cannot move stock and is named in `unknown`.
 */
export function mobileLines(items: unknown, type: 'count' | 'receive'): { lines: MobileLine[]; unknown: string[] } {
  const by = new Map<string, MobileLine>(), unknown: string[] = []
  for (const raw of Array.isArray(items) ? (items as Array<Record<string, unknown>>) : []) {
    const id = String(raw?.product_id ?? ''), name = String(raw?.product_name ?? 'Unknown item'), qty = Math.max(0, Math.round(Number(raw?.scanned_qty) || 0))
    if (!UUID.test(id)) { unknown.push(name); continue }
    const seen = by.get(id)
    if (!seen) by.set(id, { product_id: id, product_name: name, qty })
    else if (type === 'receive') seen.qty += qty
  }
  return { lines: [...by.values()], unknown }
}

export async function applyMobileCount(db: SupabaseClient, businessId: string, userId: string, lines: MobileLine[]): Promise<MobileResult | null> {
  if (!lines.length) return { applied: 0, review: 0, failed: [] }
  // 'perpetual' = a spot count. 'full' would pick up, and submit, a full count that staff are still in the middle of.
  const session = await openStocktake(db, businessId, null, 'perpetual', userId)
  if (!session) return null
  const failed: string[] = []
  for (const l of lines) if (!await countStocktakeLine(db, businessId, session.id, l.product_id, l.qty, userId)) failed.push(l.product_name)
  const done = await submitStocktake(db, businessId, session.id, userId, 'Owner', 'owner')
  if (!done) return null
  return { applied: done.committed, review: done.reviews_raised, failed }
}

/** `db` is the signed-in owner's client, so a product of another business is simply not found. */
export async function applyMobileReceive(db: SupabaseClient, businessId: string, by: string, lines: MobileLine[]): Promise<MobileResult> {
  const out: MobileResult = { applied: 0, review: 0, failed: [] }
  const outletId = await resolveOutletId(db, businessId)
  for (const l of lines) {
    if (!l.qty) continue
    const { data: own, error: ownErr } = await db.from('pos_products').select('id').eq('id', l.product_id).eq('business_id', businessId).maybeSingle()
    if (ownErr || !own) { if (ownErr) console.error('[mobile-receive] product not read:', ownErr.message); out.failed.push(l.product_name); continue }
    const now = await adjustOutletStock(supabaseAdmin, { businessId, outletId, productId: l.product_id, delta: l.qty })
    if (now === null) { out.failed.push(l.product_name); continue }
    out.applied++
    // The stock has moved. From here a problem is logged, not returned: saying "failed" would get the delivery added twice.
    const { error: copyErr } = await supabaseAdmin.rpc('increment_numeric', { p_table: 'pos_products', p_id: l.product_id, p_column: 'stock_quantity', p_amount: l.qty })
    if (copyErr) console.error('[mobile-receive] copy not updated:', copyErr.message)
    const { error: adjErr } = await supabaseAdmin.from('pos_stock_adjustments').insert({ business_id: businessId, product_id: l.product_id, outlet_id: outletId, adjustment_qty: l.qty, reason: 'Received (phone scan)', adjusted_by: by })
    if (adjErr) console.error('[mobile-receive] adjustment not logged:', adjErr.message)
    const { error: moveErr } = await supabaseAdmin.from('stock_movements').insert({ business_id: businessId, item_id: l.product_id, outlet_id: outletId, movement_type: 'receive', quantity_added: l.qty, new_stock: Math.round(now), notes: 'Received (phone scan)', written_by: 'pos/mobile-session' })
    if (moveErr) console.error('[mobile-receive] movement not logged:', moveErr.message)
  }
  return out
}

/** The sentence the person sees when they finish. */
export function mobileMessage(type: string, r: MobileResult, unknown: string[]): string {
  const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const parts: string[] = []
  if (type === 'receive') parts.push(`${s(r.applied, 'product', 'products')} added to stock.`)
  if (type === 'count') parts.push(r.applied || r.review ? `${s(r.applied, 'difference', 'differences')} saved to stock.` : 'Count saved. No differences.')
  if (r.review) parts.push(`${s(r.review, 'bigger difference is', 'bigger differences are')} waiting for the owner to approve.`)
  if (r.failed.length) parts.push(`Not saved: ${r.failed.slice(0, 5).join(', ')}.`)
  if (unknown.length) parts.push(`Skipped, not set up as products: ${unknown.slice(0, 5).join(', ')}.`)
  return parts.join(' ')
}
