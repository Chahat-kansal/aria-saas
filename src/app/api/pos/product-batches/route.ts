export const dynamic = 'force-dynamic'
import { allRows } from '@/lib/pos/read-all'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody, zId, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional(), product_id: z.string().optional() }).passthrough()

// M21 — a tracked expiry batch, from the terminal's expiry prompt. Values stored as sent.
const BatchBody = z.object({
  business_id: z.string().nullish(),
  product_id: zId.nullish(),
  expiry_date: z.string().nullish(),
  quantity_received: zNumeric.nullish(),
  quantity_remaining: zNumeric.nullish(),
  source: z.string().nullish(),
}).passthrough()

export async function GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ batches: [] })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const product_id = searchParams.get('product_id')
  const business_id = searchParams.get('business_id')
  if (!product_id || !business_id) return NextResponse.json({ batches: [] })

  // Ownership check
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ batches: [] })

  const { data } = await allRows(supabase
    .from('pos_product_batches')
    .select('id, expiry_date, quantity_remaining, expiry_tracked')
    .eq('product_id', product_id)
    .eq('business_id', business_id)
    .eq('expiry_tracked', true)
    .gt('quantity_remaining', 0)
    .order('expiry_date', { ascending: true }).order('id'))

  return NextResponse.json({ batches: data ?? [] })
}

export async function POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, BatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { business_id } = body
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  // Ownership check
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // outlet_id is NOT NULL: without it no batch was ever saved from the till.
  const outletId = await resolveOutletId(supabase, String(body.business_id), (body as { outlet_id?: string | null }).outlet_id)
  if (!outletId) return NextResponse.json({ error: 'This business has no outlet to hold stock' }, { status: 400 })

  const { data, error } = await supabase.from('pos_product_batches').insert({
    outlet_id: outletId,
    business_id: body.business_id,
    product_id: body.product_id,
    expiry_date: body.expiry_date,
    quantity_received: body.quantity_received ?? 0,
    quantity_remaining: body.quantity_remaining ?? 0,
    expiry_tracked: true,
    source: body.source ?? 'pos_sale',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).select('id').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, id: data?.id })
}
