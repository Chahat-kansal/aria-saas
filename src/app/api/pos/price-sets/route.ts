export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { allRows } from '@/lib/pos/read-all'

/**
 * MS-PRICE — price sets: a name, items with a price, and the two dates it is charged between. The dates are kept on the set's prices
 * (pos_product_prices.valid_from / valid_until); a set has no column of its own for them. No start date = it is never charged.
 */
const fail = (error: string, status = 500) => NextResponse.json({ error }, { status })
const Query = z.object({ id: z.string().uuid() })
const day = z.string().datetime({ offset: true }).nullable()
const Body = z.object({
  name: z.string().trim().min(1).max(80).optional(), description: z.string().max(300).nullish(), is_default: z.boolean().optional(),
  dates: z.object({ from: day, until: day }).optional(),
  item: z.object({ product_id: z.string().uuid(), price: z.number().positive().max(99999), quantity: z.number().int().min(1).max(999).default(1), outlet_id: z.string().uuid().nullish() }).optional(),
  remove_item: z.string().uuid().optional(),
})
type PriceRow = { id: string; price_set_id: string; product_id: string; outlet_id: string | null; quantity: number; price: number; valid_from: string | null; valid_until: string | null }

async function own(db: SupabaseClient, table: string, id: string, businessId: string, columns = 'id') {
  const { data, error } = await db.from(table).select(columns).eq('id', id).eq('business_id', businessId).maybeSingle()
  if (error) throw new Error(error.message)
  return data as unknown as Record<string, unknown> | null
}
async function _GET(_req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const [sets, rows] = await Promise.all([
    supabase.from('pos_price_sets').select('id, name, description, is_default, sort_order, outlet_name').eq('business_id', businessId).order('sort_order').order('name'),
    allRows(supabase.from('pos_product_prices').select('id, price_set_id, product_id, outlet_id, quantity, price, valid_from, valid_until').eq('business_id', businessId).gt('price', 0).order('id')),
  ])
  const bad = sets.error ?? rows.error
  if (bad) return fail(bad.message)
  const all = (rows.data ?? []) as PriceRow[]
  return NextResponse.json({ price_sets: (sets.data ?? []).map(s => {
    const items = all.filter(r => r.price_set_id === s.id), dated = items.find(r => r.valid_from)
    return { ...s, from: dated?.valid_from ?? null, until: dated?.valid_until ?? null, items }
  }) })
}
/** Only one set is the normal one, and the normal one has no dates. */
async function makeNormal(db: SupabaseClient, businessId: string, id: string): Promise<string | null> {
  const others = await db.from('pos_price_sets').update({ is_default: false }).eq('business_id', businessId).eq('is_default', true).neq('id', id)
  if (others.error) return others.error.message
  const dates = await db.from('pos_product_prices').update({ valid_from: null, valid_until: null }).eq('price_set_id', id).eq('business_id', businessId).not('valid_from', 'is', null)
  return dates.error?.message ?? null
}

async function _POST(req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const { name, description, is_default } = parsed.data
  if (!name) return fail('Give the price set a name.', 400)
  const { data, error } = await supabase.from('pos_price_sets').insert({ business_id: businessId, name, description: description || null, is_default: !!is_default }).select('id').single()
  if (error) return fail(error.message)
  const bad = is_default ? await makeNormal(supabase, businessId, data.id as string) : null
  return bad ? fail(bad) : NextResponse.json({ id: data.id }, { status: 201 })
}
async function _PATCH(req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const id = q.params.get('id')!, { name, description, is_default, dates, item, remove_item } = parsed.data
  const set = await own(supabase, 'pos_price_sets', id, businessId, 'id, is_default')
  if (!set) return fail('Price set not found.', 404)
  const change = { ...(name !== undefined ? { name } : {}), ...(description !== undefined ? { description: description || null } : {}), ...(is_default !== undefined ? { is_default } : {}) }
  if (Object.keys(change).length > 0) {
    const { error } = await supabase.from('pos_price_sets').update(change).eq('id', id).eq('business_id', businessId)
    if (error) return fail(error.message)
    const bad = is_default ? await makeNormal(supabase, businessId, id) : null
    if (bad) return fail(bad)
  }
  if (remove_item) {
    const { error } = await supabase.from('pos_product_prices').delete().eq('id', remove_item).eq('price_set_id', id).eq('business_id', businessId)
    if (error) return fail(error.message)
  }
  if (item) {
    if (!await own(supabase, 'pos_products', item.product_id, businessId)) return fail('That item is not in this business.', 404)
    if (item.outlet_id && !await own(supabase, 'pos_outlets', item.outlet_id, businessId)) return fail('That outlet is not in this business.', 404)
    // A new item in a set that is on starts and stops with the rest of it.
    const { data: dated, error: dErr } = await supabase.from('pos_product_prices').select('valid_from, valid_until').eq('business_id', businessId).eq('price_set_id', id).not('valid_from', 'is', null).limit(1)
    if (dErr) return fail(dErr.message)
    const { error } = await supabase.from('pos_product_prices').upsert({
      business_id: businessId, price_set_id: id, product_id: item.product_id, outlet_id: item.outlet_id ?? null, quantity: item.quantity, price: item.price,
      valid_from: dated?.[0]?.valid_from ?? null, valid_until: dated?.[0]?.valid_until ?? null, updated_at: new Date().toISOString(),
    }, { onConflict: 'business_id,product_id,price_set_id,outlet_id,quantity' })
    if (error) return fail(error.message)
  }
  if (dates) {
    if (dates.from && (is_default ?? set.is_default)) return fail('This is your normal price set, so it has no dates. Make another set for a special price.', 400)
    if (dates.until && (!dates.from || Date.parse(dates.until) <= Date.parse(dates.from))) return fail('The end has to be after the start.', 400)
    const { data, error } = await supabase.from('pos_product_prices').update({ valid_from: dates.from, valid_until: dates.from ? dates.until : null, updated_at: new Date().toISOString() }).eq('price_set_id', id).eq('business_id', businessId).select('id')
    if (error) return fail(error.message)
    if (dates.from && !data?.length) return fail('Add an item to this set first.', 400)
  }
  return NextResponse.json({ ok: true })
}
async function _DELETE(req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const id = q.params.get('id')!, set = await own(supabase, 'pos_price_sets', id, businessId, 'id, is_default')
  if (!set) return fail('Price set not found.', 404)
  if (set.is_default) return fail('This is your normal price set. Make another one the normal set first.', 409)
  const rows = await supabase.from('pos_product_prices').delete().eq('price_set_id', id).eq('business_id', businessId)
  if (rows.error) return fail(rows.error.message)
  const { error } = await supabase.from('pos_price_sets').delete().eq('id', id).eq('business_id', businessId)
  return error ? fail(error.message) : NextResponse.json({ ok: true })
}
export const GET = withBusinessContext('pos/price-sets', _GET)
export const POST = withBusinessContext('pos/price-sets', _POST)
export const PATCH = withBusinessContext('pos/price-sets', _PATCH)
export const DELETE = withBusinessContext('pos/price-sets', _DELETE)
