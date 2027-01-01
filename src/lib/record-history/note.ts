import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { writeDown } from '@/lib/undo/store'
import { aud } from './words'

/**
 * MS-NOTICE (M53) — the product page saved a new price or cost and wrote it down nowhere. These are written down from now on.
 * No Undo is offered for them: the page writes the same price in two tables, and lib/undo puts back one.
 */
const n = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10000) / 10000)
export async function noteMoney(i: { businessId: string; userId: string; productId: string; of: 'price' | 'cost'; was: unknown; now: unknown }): Promise<void> {
  const was = n(i.was), now = n(i.now)
  if (was === now || now === null) return
  await writeDown({ businessId: i.businessId, userId: i.userId, what: i.of + '_changed', entity: 'pos_products', ids: [i.productId], beforeState: { [i.of]: was }, changes: [`${i.of === 'price' ? 'Price' : 'Cost of one'} ${was === null ? 'not set' : aud(was)} → ${aud(now)}`] })
}
/** What it says now, read before the change. undefined = not readable, so nothing is written down rather than a wrong "was". */
export async function priceNow(businessId: string, productId: string): Promise<unknown> {
  const { data, error } = await supabaseAdmin.from('pos_products').select('price').eq('id', productId).eq('business_id', businessId).maybeSingle()
  return error || !data ? undefined : (data as { price: unknown }).price
}
export async function costsNow(businessId: string, productId: string): Promise<Map<string, unknown> | undefined> {
  const { data, error } = await allRows(supabaseAdmin.from('pos_outlet_inventory').select('id, item_cost').eq('product_id', productId).eq('business_id', businessId).order('id'))
  return error ? undefined : new Map(((data ?? []) as unknown as Array<{ id: string; item_cost: unknown }>).map(r => [r.id, r.item_cost]))
}
