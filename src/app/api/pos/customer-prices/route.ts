export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { isUuid } from '@/lib/pos/register-sync'
import { readStanding } from '@/lib/pos/customer-price-server'

const Query = z.object({ customer_id: z.string().optional() }).passthrough()

/** M107 — which groups and list a customer is on. Ids only; the till asks when a customer is put on an order in a shop with customer prices. */
async function _GET(req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const id = q.params.get('customer_id')
  if (!isUuid(id)) return NextResponse.json({ error: 'customer_id required' }, { status: 400 })
  const standing = await readStanding(supabase, businessId, id)
  return NextResponse.json({ standing: standing ?? { groups: [], list: null } })
}
const Body = z.object({ customer_id: z.string().uuid(), group_id: z.string().uuid().nullable(), list_id: z.string().uuid().nullable() })
/** Puts a customer in a group or on a price list. Both columns that name a group are kept the same. */
async function _PATCH(req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const { customer_id, group_id, list_id } = parsed.data
  for (const [table, id] of [['pos_customer_groups', group_id], ['pos_price_lists', list_id]] as const) {
    if (!id) continue
    const { data, error } = await supabase.from(table).select('id').eq('id', id).eq('business_id', businessId).maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'That group or price list is not in this business.' }, { status: 404 })
  }
  const { data, error } = await supabase.from('pos_customers').update({ customer_group_id: group_id, group_id, price_list_id: list_id }).eq('id', customer_id).eq('business_id', businessId).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data?.length) return NextResponse.json({ error: 'Customer not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
export const PATCH = withBusinessContext('pos/customer-prices', _PATCH)
export const GET = withBusinessContext('pos/customer-prices', _GET)
