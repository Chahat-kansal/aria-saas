import { allRowsFor } from '@/lib/pos/read-all'
import type { SupabaseClient } from '@supabase/supabase-js'
import { OPEN_BILL } from '@/lib/pos/open-bill-kind'

/**
 * POS-1 — a split bill that was started and never paid is a 'draft' sale. No screen listed them and nothing
 * could finish them. They now come up with the held bills; opening one puts its items in the cart, to be
 * paid the normal way, and closes the draft (it moved no stock, points or money).
 */
export const UNFINISHED = 'sale:'
/** A split being paid right now, on another till, is not lost. */
const LOST_AFTER_MS = 60 * 60_000

interface Line { product_id: string | null; product_name: string; quantity: number; unit_price: number; discount_percent: number | null; variant_id: string | null; variant_name: string | null; item_notes: string | null; modifiers: unknown }
interface Draft { id: string; source?: string | null; total_amount: number; customer_id: string | null; created_at: string; pos_sale_items: Line[]; pos_sale_payments: Array<{ id: string }> }

export async function readUnfinished(db: SupabaseClient, businessId: string, now = Date.now()) {
  const { data, error } = await db.from('pos_sales')
    .select('id, source, total_amount, customer_id, created_at, pos_sale_items(product_id, product_name, quantity, unit_price, discount_percent, variant_id, variant_name, item_notes, modifiers), pos_sale_payments(id)')
    .eq('business_id', businessId).eq('status', 'draft').or(`source.is.null,source.neq.${OPEN_BILL}`).lte('created_at', new Date(now - LOST_AFTER_MS).toISOString()).order('created_at', { ascending: false }).limit(20)
  // Held bills must still open when this part cannot be read.
  if (error) { console.error('[unfinished-bills] not read:', error.message); return [] }
  // Part paid is left alone: opening it again would ask for the paid part twice.
  // POS-2 — an open table or tab is a draft too, and it is not lost: it has its own list. Opening it here would close it.
  const open = ((data ?? []) as unknown as Draft[]).filter(s => s.source !== OPEN_BILL && (s.pos_sale_items ?? []).length > 0 && !(s.pos_sale_payments ?? []).length)
  const ids = Array.from(new Set(open.flatMap(s => s.pos_sale_items.map(i => i.product_id)).filter((x): x is string => !!x)))
  if (!ids.length) return []
  const { data: products, error: prodErr } = await allRowsFor(ids, some => db.from('pos_products').select('*').eq('business_id', businessId).in('id', some).order('id'))
  if (prodErr) { console.error('[unfinished-bills] items not read:', prodErr.message); return [] }
  const byId = new Map((products ?? []).map((p: { id: string }) => [p.id, p]))
  return open.filter(s => s.pos_sale_items.every(i => i.product_id && byId.has(i.product_id))).map(s => ({
    id: UNFINISHED + s.id, label: 'Unfinished split bill', customer_id: s.customer_id, total: Number(s.total_amount) || 0, subtotal: Number(s.total_amount) || 0, created_at: s.created_at,
    items: s.pos_sale_items.map(i => ({
      product: byId.get(i.product_id!), qty: i.quantity, unitPrice: Number(i.unit_price) || 0, label: i.product_name,
      ...(Number(i.discount_percent) ? { discount_percent: Number(i.discount_percent) } : {}), ...(i.variant_id ? { variant_id: i.variant_id, variant_name: i.variant_name } : {}),
      ...(i.item_notes ? { item_notes: i.item_notes } : {}), ...(Array.isArray(i.modifiers) && i.modifiers.length ? { modifierDetails: i.modifiers } : {}),
    })),
  }))
}
