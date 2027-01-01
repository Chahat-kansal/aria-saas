export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { needsPrice, wholesalePrice } from '@/lib/wholesale/price'
import { allRowsFor } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { logAICallSafe } from '@/lib/aria/log-ai-call'
import { z } from 'zod'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'

const Schema = z.object({
  business_id: z.string().uuid(),
  customer_id: z.string().uuid(),
})

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, Schema)
  if ('error' in parsed) return parsed.error
  const { business_id, customer_id } = parsed.data

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Find customer's last confirmed/invoiced/sent/paid order
  const { data: lastOrder } = await supabaseAdmin
    .from('wholesale_orders')
    .select('id, payment_terms, freight, delivery_address')
    .eq('business_id', business_id)
    .eq('customer_id', customer_id)
    .in('status', ['confirmed', 'invoiced', 'sent', 'paid'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!lastOrder) {
    return NextResponse.json({ error: 'No previous completed order found for this customer' }, { status: 404 })
  }

  // Fetch items from last order
  const { data: lastItems } = await supabaseAdmin
    .from('wholesale_order_items')
    .select('*')
    .eq('order_id', lastOrder.id)
    .order('position')

  // Generate new order number
  const { data: numData, error: numErr } = await supabaseAdmin.rpc('generate_wholesale_order_number')
  if (numErr) return NextResponse.json({ error: numErr.message }, { status: 500 })

  // Fetch customer payment terms
  let payment_terms = lastOrder.payment_terms ?? 'Net 14'
  const { data: cust } = await supabaseAdmin.from('customers').select('payment_terms_default').eq('id', customer_id).maybeSingle()
  if (cust?.payment_terms_default) payment_terms = cust.payment_terms_default

  // Create new draft order
  const { data: newOrder, error: orderErr } = await supabaseAdmin.from('wholesale_orders').insert({
    business_id,
    customer_id,
    order_number: numData as string,
    status: 'draft',
    source: 'reorder',
    payment_terms,
    delivery_address: lastOrder.delivery_address ?? null,
    freight: lastOrder.freight ?? 0,
    subtotal: 0,
    discount_total: 0,
    gst_total: 0,
    total: 0,
    created_by: user.id,
  }).select('*').single()

  if (orderErr) return NextResponse.json({ error: orderErr.message }, { status: 500 })

  // Duplicate items. A price somebody agreed is kept. One that is exactly the cost on file was put there by the old rule, so the new order asks
  // what this customer pays instead. The old order is not touched.
  const { data: now, error: nowErr } = await allRowsFor((lastItems ?? []).map(i => i.product_id), some => supabaseAdmin.from('pos_products').select('id, price, cost_price').eq('business_id', business_id).in('id', some).order('id'))
  const { data: tier, error: tierErr } = await supabaseAdmin.from('customers').select('wholesale_tier').eq('id', customer_id).maybeSingle()
  if (nowErr || tierErr) console.error('[from-last] prices not read:', (nowErr ?? tierErr)!.message)
  const product = new Map((now ?? []).map(r => [r.id as string, r]))
  const copied = (lastItems ?? []).map((i: Record<string, unknown>) => {
    const r = product.get(String(i.product_id)), cost = Number(r?.cost_price)
    if (!r || !(cost > 0) || Number(i.unit_price) !== cost) return i
    const unit = wholesalePrice(r.price, tier?.wholesale_tier), old = Number(i.line_total) || 0
    const line_total = Math.round((unit ?? 0) * Number(i.quantity) * (1 - (Number(i.discount_pct) || 0) / 100) * 100) / 100
    return { ...i, unit_price: unit ?? 0, retail_price: unit === null ? null : r.price, line_total, discount_amount: Math.round(((unit ?? 0) * Number(i.quantity) - line_total) * 100) / 100, gst_amount: old > 0 ? Math.round(line_total * ((Number(i.gst_amount) || 0) / old) * 100) / 100 : 0 }
  })
  if (copied.length > 0) {
    const newItems = copied.map((item: Record<string, unknown>, idx: number) => ({
      order_id: (newOrder as { id: string }).id,
      product_id: item.product_id ?? null,
      sku: item.sku ?? null,
      name: item.name,
      description: item.description ?? null,
      quantity: item.quantity,
      unit_price: item.unit_price,
      retail_price: needsPrice(item) ? null : item.retail_price ?? item.unit_price,
      discount_pct: item.discount_pct ?? 0,
      discount_amount: item.discount_amount ?? 0,
      line_total: item.line_total,
      gst_amount: item.gst_amount ?? 0,
      position: idx,
    }))
    const { error: itemsErr } = await supabaseAdmin.from('wholesale_order_items').insert(newItems)
    if (itemsErr) return NextResponse.json({ error: 'The order was made, but its lines were not copied: ' + itemsErr.message }, { status: 500 })
  }

  // Recalculate totals
  const subtotal = copied.reduce((s: number, i: Record<string, unknown>) => s + (Number(i.line_total) || 0), 0)
  const freight = Number(lastOrder.freight) || 0

  // Get customer discount
  const { data: custFull } = await supabaseAdmin.from('customers').select('wholesale_discount_pct').eq('id', customer_id).maybeSingle()
  const discountPct = Number(custFull?.wholesale_discount_pct) || 0
  const discount_total = Math.round(subtotal * (discountPct / 100) * 100) / 100
  const taxable = subtotal - discount_total + freight
  const gst_total = Math.round(taxable * 0.10 * 100) / 100
  const total = Math.round((taxable + gst_total) * 100) / 100

  noted(await supabaseAdmin.from('wholesale_orders').update({ subtotal, discount_total, freight, gst_total, total }).eq('id', (newOrder as { id: string }).id), 'wholesale_orders update')

  // Log to aria_ai_calls
  await logAICallSafe({
      business_id,
      agent_key: 'wholesale_reorder',
      provider: 'other',
      model_id: 'none',
      role: 'other',
      input_tokens: 0,
      output_tokens: 0,
      success: true,
      request_summary: 'Reorder from last order for customer ' + customer_id,
      response_summary: 'Created new draft order ' + (newOrder as { order_number: string }).order_number,
  })

  const { data: finalOrder } = await supabaseAdmin.from('wholesale_orders').select('*').eq('id', (newOrder as { id: string }).id).single()
  return NextResponse.json({ order: finalOrder }, { status: 201 })
}

export const POST = withErrorCapture('wholesale/orders/from-last', _POST)
