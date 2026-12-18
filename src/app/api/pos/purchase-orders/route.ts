export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zId, zNumeric } from '@/lib/api/validate'

// M21 — a new draft purchase order header. Optional body; every field has a default.
const PurchaseOrderPostBody = z.object({
  supplier_id: zId.nullish(),
  notes: z.string().nullish(),
  expected_date: z.string().nullish(),
  subtotal: zNumeric.nullish(),
  tax_amount: zNumeric.nullish(),
  total: zNumeric.nullish(),
}).passthrough()

async function getBizId(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data } = await supabase.from('businesses')
    .select('id').eq('user_id', userId).eq('is_active', true).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bizId = await getBizId(supabase, user.id)
  if (!bizId) return NextResponse.json({ error: 'No business' }, { status: 404 })

  const { data: orders } = await supabaseAdmin
    .from('pos_purchase_orders')
    .select('*, pos_suppliers(name, contact_email)')
    .eq('business_id', bizId)
    .order('created_at', { ascending: false })
    .limit(100)

  return NextResponse.json({ orders: orders ?? [] })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bizId = await getBizId(supabase, user.id)
  if (!bizId) return NextResponse.json({ error: 'No business' }, { status: 404 })

  const parsed = await validateOptionalBody(req, PurchaseOrderPostBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { supplier_id, notes, expected_date, subtotal, tax_amount, total } = body

  const { data: order, error: err } = await supabaseAdmin
    .from('pos_purchase_orders').insert({
      business_id: bizId,
      supplier_id: supplier_id ?? null,
      notes: notes ?? null,
      status: 'draft',
      expected_date: expected_date ?? null,
      subtotal: subtotal ?? 0,
      tax_amount: tax_amount ?? 0,
      total: total ?? 0,
      created_at: new Date().toISOString(),
      source: 'aria_pos',
    }).select('id').single()

  if (err) return NextResponse.json({ error: err.message }, { status: 500 })
  return NextResponse.json({ ok: true, id: order?.id })
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bizId = await getBizId(supabase, user.id)
  if (!bizId) return NextResponse.json({ error: 'No business' }, { status: 404 })
  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  await supabaseAdmin.from('pos_purchase_orders').delete().eq('id', id).eq('business_id', bizId)
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('pos/purchase-orders', _GET)
export const POST = withErrorCapture('pos/purchase-orders', _POST)
export const DELETE = withErrorCapture('pos/purchase-orders', _DELETE)
