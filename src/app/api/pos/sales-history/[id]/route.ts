export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { waitUntil } from '@vercel/functions'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { reverseEarnOnSale } from '@/lib/loyalty/reverseEarnOnSale'
import { recordSaleMovements, VOID_MOVEMENT_TYPE, type SaleMovementLine } from '@/lib/inventory/record-sale-movement'
import { resolveOutletId, adjustOutletStock } from '@/lib/inventory/outlet-stock'

type Params = { params: { id: string } }

async function _GET(_req: Request, { params }: Params, { supabase, businessId: bid }: BusinessContext) {
  const { id } = params
  const { data: sale } = await supabase.from('pos_sales').select('*').eq('id', id).eq('business_id', bid).maybeSingle()
  if (!sale) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const [items, payments, edits, returns] = await Promise.all([
    supabase.from('pos_sale_items').select('*').eq('sale_id', id).order('created_at'),
    supabase.from('pos_sale_payments').select('*').eq('sale_id', id),
    supabase.from('pos_sale_edits').select('*').eq('sale_id', id).order('edited_at', { ascending: false }),
    supabase.from('pos_sale_returns').select('*').eq('original_sale_id', id),
  ])

  return NextResponse.json({
    sale,
    items: items.data ?? [],
    payments: payments.data ?? [],
    edits: edits.data ?? [],
    returns: returns.data ?? [],
  })
}

async function _PATCH(req: Request, { params }: Params, { supabase, userId, businessId: bid }: BusinessContext) {
  const { id } = params
  const { data: posUser } = await supabase.from('pos_users').select('id, role, permissions').eq('business_id', bid).eq('auth_user_id', userId).maybeSingle()
  const canEdit = !!(posUser?.permissions as Record<string, unknown> | null)?.can_reopen_sale
    || ['manager', 'admin', 'owner'].includes(posUser?.role ?? '')
  if (!canEdit) {
    const { data: ownsBiz } = await supabase.from('businesses').select('id').eq('id', bid).eq('user_id', userId).maybeSingle()
    if (!ownsBiz) return NextResponse.json({ error: 'Permission denied: manager role or can_reopen_sale required' }, { status: 403 })
  }

  const body = await req.json()
  const { field_changed, new_value, reason } = body
  if (!field_changed || reason == null) return NextResponse.json({ error: 'field_changed and reason required' }, { status: 400 })

  const EDITABLE = new Set(['notes', 'internal_comment', 'external_notes', 'customer_id', 'customer_name', 'customer_phone'])
  if (!EDITABLE.has(field_changed)) {
    return NextResponse.json({ error: `Field "${field_changed}" is not editable on a completed sale` }, { status: 400 })
  }

  const { data: sale } = await supabase.from('pos_sales').select('id, business_id, status').eq('id', id).eq('business_id', bid).maybeSingle()
  if (!sale) return NextResponse.json({ error: 'Sale not found' }, { status: 404 })

  const { data: oldRow } = await supabase.from('pos_sales').select(field_changed).eq('id', id).maybeSingle()
  const oldValue = (oldRow as Record<string, unknown> | null)?.[field_changed]

  const { error: updateErr } = await supabase.from('pos_sales').update({
    [field_changed]: new_value,
    last_edited_at: new Date().toISOString(),
    last_edited_by: userId,
  }).eq('id', id).eq('business_id', bid)
  if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 })

  const { error: editLogErr } = await supabase.from('pos_sale_edits').insert({
    sale_id: id,
    business_id: bid,
    edited_by: userId,
    action: 'field_edit',
    field_changed,
    old_value: String(oldValue ?? ''),
    new_value: String(new_value ?? ''),
    reason: String(reason).slice(0, 500),
  })
  // LIVE-REPAIR-5 — the edit has happened; a failed audit row is logged, not a 500.
  if (editLogErr) console.error('[pos/sales-history edit] pos_sale_edits insert failed:', editLogErr.message)

  return NextResponse.json({ ok: true })
}

async function _DELETE(req: Request, { params }: Params, { supabase, userId, businessId: bid }: BusinessContext) {
  const { id } = params
  const { data: posUser } = await supabase.from('pos_users').select('id, role, permissions').eq('business_id', bid).eq('auth_user_id', userId).maybeSingle()
  const canVoid = !!(posUser?.permissions as Record<string, unknown> | null)?.can_void
    || ['manager', 'admin', 'owner'].includes(posUser?.role ?? '')
  if (!canVoid) {
    const { data: ownsBiz } = await supabase.from('businesses').select('id').eq('id', bid).eq('user_id', userId).maybeSingle()
    if (!ownsBiz) return NextResponse.json({ error: 'Permission denied: can_void required' }, { status: 403 })
  }

  const body = await req.json()
  const reason = String(body.reason ?? '').slice(0, 500)
  if (!reason) return NextResponse.json({ error: 'Void reason required' }, { status: 400 })

  const { data: sale, error: saleErr } = await supabase.from('pos_sales').select('id, business_id, status, total_amount, outlet_id').eq('id', id).eq('business_id', bid).maybeSingle()
  if (saleErr) return NextResponse.json({ error: saleErr.message }, { status: 500 })
  if (!sale) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (sale.status === 'voided') return NextResponse.json({ error: 'Already voided' }, { status: 400 })

  const { error: voidErr } = await supabase.from('pos_sales').update({
    status: 'voided',
    last_edited_at: new Date().toISOString(),
    last_edited_by: userId,
  }).eq('id', id).eq('business_id', bid)
  // LIVE-REPAIR-5 — fail closed: if the sale was not voided, reverse nothing (no loyalty, no stock).
  if (voidErr) return NextResponse.json({ error: voidErr.message }, { status: 500 })

  // LOYALTY-FINISH — reverse any loyalty points earned on this sale. Never
  // blocks the void itself; a reversal failure is logged, not fatal.
  try {
    await reverseEarnOnSale({ businessId: bid, saleId: id, totalAmount: Number(sale.total_amount ?? 0) })
  } catch (e) { console.error('[pos/sales-history void] loyalty reversal failed:', (e as Error).message) }

  // INV-DECREMENT-VERIFY — SECOND BYPASS FOUND. This void reversed LOYALTY but never reversed
  // STOCK: goods came back over the counter and the ledger never heard about it. Same shape as the
  // layby gap, opposite direction. Now funnels through the same shared reversal path
  // pos/sales/[id]/void already uses — idempotent at the DB
  // (stock_movements_reversal_line_uniq), so a double-void can't double-restore.
  try {
    const { data: voidItems } = await supabase.from('pos_sale_items')
      .select('product_id, quantity').eq('sale_id', id)
    const voidLines = (voidItems ?? []).filter(i => i.product_id && Number(i.quantity) > 0)
    if (voidLines.length > 0) {
      const voidOutletId = await resolveOutletId(supabase, bid, (sale as { outlet_id?: string | null }).outlet_id ?? null)
      const movementLines: SaleMovementLine[] = []
      for (const i of voidLines) {
        const itemsOnHand = await adjustOutletStock(supabase, {
          businessId: bid, outletId: voidOutletId, productId: i.product_id as string, delta: Math.abs(Number(i.quantity)),
        })
        movementLines.push({ itemId: i.product_id as string, quantitySold: Math.abs(Number(i.quantity)), newStock: itemsOnHand })
      }
      await recordSaleMovements(supabase, {
        businessId: bid, saleId: id, lines: movementLines,
        movementType: VOID_MOVEMENT_TYPE, outletId: voidOutletId, writtenBy: 'pos/sales-history/[id]:void',
      })
    }
  } catch (e) { console.error('[pos/sales-history void] stock reversal failed:', (e as Error).message) }

  const { error: voidLogErr } = await supabase.from('pos_sale_edits').insert({
    sale_id: id,
    business_id: bid,
    edited_by: userId,
    action: 'void',
    field_changed: 'status',
    old_value: sale.status,
    new_value: 'voided',
    reason,
  })
  // The void has happened; a failed audit row is logged, not a 500.
  if (voidLogErr) console.error('[pos/sales-history void] pos_sale_edits insert failed:', voidLogErr.message)

  // FIX-SWEEP-A P9 — the observation awaits a model call (ariaInsight) and createDecision; it no
  // longer holds the response. Same observation, after the response, via waitUntil (the
  // create-sale.ts / cart-line-actions pattern).
  waitUntil((async () => { try {
    const { ariaObserve } = await import('@/lib/aria/brain')
    await ariaObserve({
      business_id: bid,
      category: 'sales',
      event_type: 'sale_void',
      data: { sale_id: id, reason, voided_by_role: posUser?.role ?? 'owner' },
      triggered_by: userId,
    })
  } catch (e) { console.error('[non-fatal]', e) } })())

  return NextResponse.json({ ok: true })
}

export const GET = withBusinessContext('pos/sales-history/[id]', _GET)
export const PATCH = withBusinessContext('pos/sales-history/[id]', _PATCH)
export const DELETE = withBusinessContext('pos/sales-history/[id]', _DELETE)
