export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { wholesalePrice } from '@/lib/wholesale/price'
import { z } from 'zod'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'

async function verifyOrderOwnership(orderId: string, userId: string) {
  const supabase = createServerSupabaseClient()
  const { data: biz } = await supabase.from('businesses').select('id').eq('user_id', userId)
  if (!biz || biz.length === 0) return null
  const bizIds = biz.map((b: { id: string }) => b.id)

  const { data: order } = await supabaseAdmin
    .from('wholesale_orders')
    .select('id, business_id, customer_id')
    .eq('id', orderId)
    .in('business_id', bizIds)
    .maybeSingle()
  return order
}

const AddItemSchema = z.object({
  product_id: z.string().uuid().optional().nullable(),
  sku: z.string().optional().nullable(),
  name: z.string().min(1).max(500),
  description: z.string().optional().nullable(),
  quantity: z.number().positive().int(),
  unit_price_override: z.number().min(0).optional().nullable(),
})

async function _POST(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const order = await verifyOrderOwnership(params.id, user.id)
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateBody(req, AddItemSchema)
  if ('error' in parsed) return parsed.error
  const { product_id, sku, name, description, quantity, unit_price_override } = parsed.data

  // Fetch product for auto-pricing
  // INTEL-COMPUTE-3 — also fetch tax_code_id: gst_amount below used to be a flat line_total*0.10
  // regardless of the product's real GST treatment. Verified live (project nxfzippunqvqsvkmwtjv):
  // zero products across the entire database are currently configured with a non-GST tax code, so
  // no real exemption has actually been mischarged yet — but the mechanism guaranteed a wrong
  // figure the instant a GST-free/WET/LCT product was wholesaled, since it never even selected
  // tax_code_id to check.
  let product: Record<string, unknown> | null = null
  if (product_id) {
    const { data: p, error: pErr } = await supabaseAdmin.from('pos_products').select('id, name, sku, price, tax_code_id').eq('id', product_id).eq('business_id', order.business_id).maybeSingle()
    if (pErr) return NextResponse.json({ error: 'The item could not be read, so it was not added. Try again.' }, { status: 500 })
    product = p
  }
  let gstRatePct = 10 // default GST if no tax_code_id resolvable (matches prior behaviour)
  if (product?.tax_code_id) {
    const { data: taxCode } = await supabaseAdmin.from('pos_tax_codes').select('rate').eq('id', product.tax_code_id as string).maybeSingle()
    if (taxCode?.rate != null) gstRatePct = Number(taxCode.rate)
  }

  // Fetch customer for tier pricing
  let customer: Record<string, unknown> | null = null
  if (order.customer_id) {
    const { data: c } = await supabaseAdmin.from('customers').select('wholesale_tier, wholesale_discount_pct').eq('id', order.customer_id).maybeSingle()
    customer = c
  }

  // No typed price, no tier and no list price: saved as waiting for one (lib/wholesale/price.ts), and the order cannot be sent.
  const charged = unit_price_override ?? wholesalePrice(product?.price, customer?.wholesale_tier)
  const unit_price = charged ?? 0
  const retail_price = charged === null ? null : product ? (Number(product.price) || 0) : unit_price
  const line_total = Math.round(unit_price * quantity * 100) / 100
  // INTEL-COMPUTE-3 — resolved gstRatePct (real per-product tax code) replaces the hardcoded 0.10.
  // wholesale prices are GST-exclusive (totals/route.ts adds GST on top of subtotal), so the correct
  // extraction is line_total * rate/100, not the inclusive-price rate/(100+rate) formula used
  // elsewhere for retail POS prices.
  const gst_amount = Math.round(line_total * (gstRatePct / 100) * 100) / 100

  // Get position
  const { count } = await supabaseAdmin
    .from('wholesale_order_items')
    .select('id', { count: 'exact', head: true })
    .eq('order_id', params.id)

  const { data: item, error } = await supabaseAdmin.from('wholesale_order_items').insert({
    order_id: params.id,
    product_id: product_id ?? null,
    sku: sku ?? (product?.sku as string | null) ?? null,
    name,
    description: description ?? null,
    quantity,
    unit_price,
    retail_price,
    discount_pct: 0,
    discount_amount: 0,
    line_total,
    gst_amount,
    position: (count ?? 0),
  }).select('*').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ item, needs_price: charged === null }, { status: 201 })
}

const RemoveItemSchema = z.object({
  item_id: z.string().uuid(),
})

async function _DELETE(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const order = await verifyOrderOwnership(params.id, user.id)
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateBody(req, RemoveItemSchema)
  if ('error' in parsed) return parsed.error
  const { item_id } = parsed.data

  const { error } = await supabaseAdmin
    .from('wholesale_order_items')
    .delete()
    .eq('id', item_id)
    .eq('order_id', params.id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ ok: true })
}

export const POST   = withErrorCapture('wholesale/orders/[id]/items', _POST)
export const DELETE = withErrorCapture('wholesale/orders/[id]/items', _DELETE)
