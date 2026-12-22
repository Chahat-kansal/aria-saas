export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 10

import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'

const catalogueId = (id: unknown): string | null => (typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null)

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const { data: { user } } = await supabase.auth.getUser()
  const body = await req.json().catch(() => ({}))
  const { cart_items = [], total_amount = 0, tax_amount = 0, outlet_id, served_by, customer_id } = body

  if (!Array.isArray(cart_items) || cart_items.length === 0) {
    return NextResponse.json({ error: 'cart_items required' }, { status: 400 })
  }

  const { data: sale, error: saleErr } = await supabase
    .from('pos_sales')
    .insert({
      business_id: bid,
      outlet_id: outlet_id ?? null,
      status: 'draft',
      payment_method: 'split',
      total_amount,
      subtotal: total_amount - tax_amount,
      tax_amount,
      discount_amount: 0,
      served_by: served_by ?? user?.email ?? 'unknown',
      customer_id: customer_id ?? null,
    })
    .select('id')
    .single()

  if (saleErr || !sale) {
    return NextResponse.json({ error: saleErr?.message ?? 'Failed to create draft sale' }, { status: 500 })
  }

  const itemRows = cart_items.map((it: any) => ({
    sale_id: sale.id,
    business_id: bid,
    product_id: catalogueId(it.product_id ?? it.id), // a "+ Item" line has no product: its id is custom-…
    product_name: it.product_name ?? it.name ?? 'Unknown',
    quantity: Math.max(1, Math.round(Number(it.quantity ?? it.qty ?? 1))),
    unit_price: it.unit_price ?? it.price ?? 0,
    line_total: it.line_total ?? ((it.quantity ?? it.qty ?? 1) * (it.unit_price ?? it.price ?? 0)),
    tax_rate: 10,
    discount_percent: 0,
  }))

  const { error: itemsErr } = await supabase.from('pos_sale_items').insert(itemRows)
  if (itemsErr) {
    const { error: undoErr } = await supabase.from('pos_sales').update({ status: 'voided', void_reason: 'system:items_insert_failed' }).eq('id', sale.id)
    if (undoErr) console.error('[sales/draft] could not void a draft without items:', sale.id, undoErr.message)
    return NextResponse.json({ error: itemsErr.message }, { status: 500 })
  }

  return NextResponse.json({ sale_id: sale.id, status: 'draft' })
}

export const POST = withBusinessContext('pos/sales/draft', _POST)