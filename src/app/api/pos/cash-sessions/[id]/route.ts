export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { waitUntil } from '@vercel/functions'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { computeExpectedCashCents, computeVarianceCents, classifyVariance } from '@/lib/pos/cash-session-engine'

type Params = { params: { id: string } }

async function _GET(_req: Request, { params }: Params, { supabase, businessId: bid }: BusinessContext) {
  const { id } = params
  const { data: session, error } = await supabase.from('pos_cash_sessions').select('*').eq('id', id).eq('business_id', bid).maybeSingle()
  if (error?.code === '42P01') return NextResponse.json({ session: null, sales: [] })
  if (!session) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: sales } = await supabase.from('pos_sales')
    .select('id, sale_number, total_amount, payment_method, status, created_at')
    .eq('business_id', bid)
    .eq('session_id', id)
    .order('created_at', { ascending: false })

  return NextResponse.json({ session, sales: sales ?? [] })
}

async function _PATCH(req: Request, { params }: Params, { supabase, userId, businessId: bid }: BusinessContext) {
  const { id } = params
  const { data: session, error: sessErr } = await supabase.from('pos_cash_sessions').select('*').eq('id', id).eq('business_id', bid).maybeSingle()
  if (sessErr?.code === '42P01') return NextResponse.json({ error: 'Cash sessions table not created' }, { status: 503 })
  if (!session) return NextResponse.json({ error: 'Session not found' }, { status: 404 })
  if (session.status !== 'open') return NextResponse.json({ error: 'Session is already closed' }, { status: 400 })

  const body = await req.json()
  const actual_cash_cents = Math.round(Number(body.actual_cash_cents) || 0)
  const closure_note = String(body.closure_note ?? '').slice(0, 500)
  const closed_by = String(body.closed_by_name ?? userId).slice(0, 200)

  // Compute totals from sales in this session
  const { data: sessionSales } = await supabase.from('pos_sales')
    .select('id, total_amount, payment_method, status')
    .eq('business_id', bid).eq('session_id', id).eq('status', 'completed')

  const total_cash_sales = (sessionSales ?? []).filter(s => s.payment_method === 'cash').reduce((sum, s) => sum + (Number(s.total_amount) || 0), 0)
  const total_card_sales = (sessionSales ?? []).filter(s => s.payment_method !== 'cash').reduce((sum, s) => sum + (Number(s.total_amount) || 0), 0)

  // BUGFIX-POS-4 FIX 2 — the prior query used `.slice(0,0)` (always empty) AND never selected `id`, so
  // total_refunds was ALWAYS 0 → expected_cash overstated → false "short" variance. Select id (above) + use
  // the real sale ids here so cash refunds are subtracted from expected cash.
  const sessionSaleIds = (sessionSales ?? []).map(s => s.id as string)
  // BROKEN-WRITES-1 — the column is total_refunded; asking for refund_amount failed the read, so refunds were
  // still always 0. A failed read now stops the close: a till closed on a wrong expected figure cannot be redone.
  const { data: sessionReturns, error: returnsErr } = sessionSaleIds.length
    ? await supabase.from('pos_sale_returns').select('total_refunded, refund_method, original_sale_id').in('original_sale_id', sessionSaleIds)
    : { data: [], error: null }
  if (returnsErr) return NextResponse.json({ error: 'Refunds could not be read, so the till was not closed: ' + returnsErr.message }, { status: 500 })
  const cashSaleIds = new Set((sessionSales ?? []).filter(s => s.payment_method === 'cash').map(s => s.id as string))
  const total_refunds = (sessionReturns ?? []).reduce((sum, r) => sum + (Number(r.total_refunded) || 0), 0)
  // Only money handed back from the drawer lowers the cash expected in it: a cash refund, or
  // "original payment" on a sale that was paid in cash. Store credit and card refunds leave the drawer alone.
  const cash_refunds = (sessionReturns ?? [])
    .filter(r => r.refund_method === 'cash' || (r.refund_method === 'original_payment' && cashSaleIds.has(r.original_sale_id as string)))
    .reduce((sum, r) => sum + (Number(r.total_refunded) || 0), 0)

  const expected_cash_cents = computeExpectedCashCents(Number(session.opening_float) || 0, total_cash_sales, cash_refunds)
  const variance_cents = computeVarianceCents(expected_cash_cents, actual_cash_cents)
  const classification = classifyVariance(variance_cents, total_cash_sales)

  const { error: updateErr } = await supabase.from('pos_cash_sessions').update({
    status: 'closed',
    closed_at: new Date().toISOString(),
    closed_by,
    closing_float: actual_cash_cents / 100,
    total_cash_sales: +total_cash_sales.toFixed(2),
    total_card_sales: +total_card_sales.toFixed(2),
    total_refunds: +total_refunds.toFixed(2),
    expected_cash_cents,
    actual_cash_cents,
    variance_cents,
    closure_note,
  }).eq('id', id).eq('business_id', bid)

  if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 })

  if (classification === 'significant_short' || classification === 'significant_over') {
    // FIX-SWEEP-A P9 — the observation awaits a model call (ariaInsight) and createDecision; it no
    // longer holds the response. Same observation, after the response, via waitUntil (the
    // create-sale.ts / cart-line-actions pattern).
    waitUntil((async () => { try {
      const { ariaObserve } = await import('@/lib/aria/brain')
      await ariaObserve({
        business_id: bid,
        category: 'cashflow',
        event_type: 'cash_variance',
        data: { session_id: id, variance_cents, classification, total_cash_sales },
        triggered_by: userId,
      })
    } catch (e) { console.error('[non-fatal]', e) } })())
  }

  return NextResponse.json({ ok: true, variance_cents, classification, expected_cash_cents })
}

export const GET = withBusinessContext('pos/cash-sessions/[id]', _GET)
export const PATCH = withBusinessContext('pos/cash-sessions/[id]', _PATCH)
