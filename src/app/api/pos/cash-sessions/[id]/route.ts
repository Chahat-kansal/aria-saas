export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { allRows } from '@/lib/pos/read-all'
import { waitUntil } from '@vercel/functions'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { readTillMoney, type TillMoney } from '@/lib/pos/till-money'
import { computeVarianceCents, classifyVariance } from '@/lib/pos/cash-session-engine'

type Params = { params: { id: string } }

async function _GET(_req: Request, { params }: Params, { supabase, businessId: bid }: BusinessContext) {
  const { id } = params
  const { data: session, error } = await supabase.from('pos_cash_sessions').select('*').eq('id', id).eq('business_id', bid).maybeSingle()
  if (error?.code === '42P01') return NextResponse.json({ session: null, sales: [] })
  if (!session) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: sales } = await allRows(supabase.from('pos_sales')
    .select('id, sale_number, total_amount, payment_method, status, created_at')
    .eq('business_id', bid)
    .eq('session_id', id)
    .order('created_at', { ascending: false }).order('id'))

  let till: TillMoney | null = null
  try { till = await readTillMoney(supabase, bid, session) } catch (e) { console.error('[pos/cash-sessions] register count failed', (e as Error).message) }
  return NextResponse.json({ session, sales: sales ?? [], till })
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

  // POS-1 — the one register count. This read refunds from pos_sale_returns, which nothing writes to.
  let m: TillMoney
  try { m = await readTillMoney(supabase, bid, session) }
  catch (e) { return NextResponse.json({ error: 'The sales could not be read, so the till was not closed: ' + (e as Error).message }, { status: 500 }) }
  const total_cash_sales = m.cashSales, total_card_sales = m.otherSales, total_refunds = m.refunds
  const expected_cash_cents = Math.round(m.expectedCash * 100)
  const variance_cents = computeVarianceCents(expected_cash_cents, actual_cash_cents)
  const classification = classifyVariance(variance_cents, total_cash_sales)

  const { data: closedRows, error: updateErr } = await supabase.from('pos_cash_sessions').update({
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
  }).eq('id', id).eq('business_id', bid).eq('status', 'open').select('id')

  if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 })
  // M62 — another till closed it while this one was counting. Its figures are never written over.
  if (!closedRows?.length) return NextResponse.json({ error: 'This register was closed on another screen just now. Nothing was changed. Reload to see its count.' }, { status: 409 })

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
