export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { allRows } from '@/lib/pos/read-all'
import { tendersOf } from '@/lib/pos/refund-math'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional(), limit: z.string().optional() }).passthrough()

// M21 — which closed register session to report on. The handler keeps its own 'session_id required'.
const ShiftReportBody = z.object({
  session_id: z.string().nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ reports: [] })
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id')
  if (id) {
    const { data } = await supabase.from('pos_shift_reports').select('*').eq('id', id).eq('business_id', bid).maybeSingle()
    return NextResponse.json({ report: data ?? null })
  }
  const limit = Math.min(parseInt(searchParams.get('limit') ?? '20'), 100)
  const { data } = await supabase.from('pos_shift_reports').select('*').eq('business_id', bid).order('shift_end', { ascending: false }).limit(limit)
  const reports = data ?? []

  // Compute labour cost + ratio from timesheets overlapping each shift window
  const augmented = await Promise.all(reports.map(async (r: { shift_start: string; shift_end: string; total_revenue: number | null }) => {
    const { data: ts } = await allRows(supabase.from('pos_timesheets')
      .select('hours_worked, pay_rate_cents, total_pay_cents')
      .eq('business_id', bid)
      .gte('clock_in', r.shift_start)
      .lte('clock_in', r.shift_end).order('id'));
    const totalHours = (ts ?? []).reduce((a, t: { hours_worked: number | null }) => a + Number(t.hours_worked ?? 0), 0);
    const labourCents = (ts ?? []).reduce((a, t: { hours_worked: number | null; pay_rate_cents: number | null; total_pay_cents: number | null }) => a + Number(t.total_pay_cents ?? Number(t.pay_rate_cents ?? 0) * Number(t.hours_worked ?? 0)), 0);
    const revenue = Number(r.total_revenue ?? 0);
    const ratio = revenue > 0 ? (labourCents / 100) / revenue * 100 : 0;
    return {
      ...r,
      labour_hours: Math.round(totalHours * 10) / 10,
      labour_cost_dollars: Math.round(labourCents / 100 * 100) / 100,
      labour_ratio_pct: Math.round(ratio * 10) / 10,
      revenue_per_hour: totalHours > 0 ? Math.round((revenue / totalHours) * 100) / 100 : 0,
    };
  }));

  return NextResponse.json({ reports: augmented })
}

async function _POST(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, ShiftReportBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (!body.session_id) return NextResponse.json({ error: 'session_id required' }, { status: 400 })

  const { data: session } = await supabaseAdmin.from('pos_cash_sessions').select('*').eq('id', body.session_id).eq('business_id', bid).maybeSingle()
  if (!session) return NextResponse.json({ error: 'Session not found' }, { status: 404 })

  const shiftStart = String(session.opened_at)
  const shiftEnd = String(session.closed_at ?? new Date().toISOString())

  // ROWS-1 — a till left open for weeks can pass 1,000 sales, and the report totalled the first 1,000.
  const { data: sales, error: salesErr } = await allRows(supabaseAdmin.from('pos_sales')
    .select('id,total_amount,payment_method,payment_subtype,split_cash,split_card,gift_card_amount,gift_card_code,status,created_at,served_by,pos_sale_items(quantity,unit_price,pos_products(name))')
    .eq('business_id', bid).eq('session_id', body.session_id).order('id'))
  if (salesErr) return NextResponse.json({ error: 'The sales could not be read: ' + salesErr.message }, { status: 500 })

  // INTEL-COMPUTE-4 — validSales (`status !== 'voided'`) still admitted draft/refunded rows. The
  // Math.max(0, ...) clamps zeroed a refund's contribution to the NUMERATOR but validSales.length
  // (the denominator) still counted it — a real transaction that contributed $0 revenue mechanically
  // dragged avgBasket down. status='completed' matches getRevenueSnapshot()'s canonical rule and, since
  // completed sales are never negative, makes the Math.max(0, ...) clamps unnecessary (kept as a
  // no-op safety net, not removed, per extend-never-remove).
  const completedSales = (sales ?? []).filter((s: any) => s.status === 'completed')
  const voidedSales = (sales ?? []).filter((s: any) => s.status === 'voided')
  const refundedSales = (sales ?? []).filter((s: any) => s.status === 'refunded')
  const totalRevenue = completedSales.reduce((s: number, x: any) => s + Math.max(0, Number(x.total_amount ?? 0)), 0)
  const avgBasket = completedSales.length > 0 ? totalRevenue / completedSales.length : 0

  const payBreakdown: Record<string, number> = {}
  for (const s of completedSales) {
    // By what was really handed over: a split bill is its cash and its card, not "split".
    for (const [m, n] of Object.entries(tendersOf(s, []))) payBreakdown[m] = Math.round(((payBreakdown[m] ?? 0) + n) * 100) / 100
  }

  const productMap: Record<string, { name: string; qty: number; revenue: number }> = {}
  for (const s of completedSales) {
    for (const item of (s.pos_sale_items ?? []) as any[]) {
      const name = item.pos_products?.name ?? 'Unknown'
      if (!productMap[name]) productMap[name] = { name, qty: 0, revenue: 0 }
      productMap[name].qty += Number(item.quantity ?? 1)
      productMap[name].revenue += Number(item.quantity ?? 1) * Number(item.unit_price ?? 0)
    }
  }
  const topProducts = Object.values(productMap).sort((a, b) => b.revenue - a.revenue).slice(0, 5)

  const { data: timesheets } = await allRows(supabaseAdmin.from('pos_timesheets')
    .select('staff_name,hours_worked').eq('business_id', bid)
    .gte('clock_in', shiftStart).lte('clock_in', shiftEnd).order('id'))
  const staffOnShift = (timesheets ?? []).map((t: any) => ({ name: t.staff_name, hours: t.hours_worked != null ? +(Number(t.hours_worked)).toFixed(1) : null }))

  const varianceCents = Number(session.variance_cents ?? 0)

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  let ariaSummary = ''
  try {
    const msg = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001', max_tokens: 200,
      system: 'You are Aria. Write a 2-3 sentence end-of-shift summary for a business owner. Be specific and warm. Under 50 words.',
      messages: [{ role: 'user', content: `${completedSales.length} transactions, A$${totalRevenue.toFixed(2)} revenue, avg A$${avgBasket.toFixed(2)}. Voids: ${voidedSales.length}. Refunds: ${refundedSales.length}. Cash variance: ${(varianceCents/100).toFixed(2)}. Top: ${topProducts[0]?.name ?? 'none'}.` }],
    })
    ariaSummary = msg.content[0].type === 'text' ? msg.content[0].text : ''
  } catch { ariaSummary = `${completedSales.length} transactions totalling A$${totalRevenue.toFixed(2)}.` }

  const { data: report, error } = await supabaseAdmin.from('pos_shift_reports').insert({
    business_id: bid, session_id: body.session_id,
    cashier_name: String(session.closed_by ?? session.opened_by ?? ''),
    shift_start: shiftStart, shift_end: shiftEnd,
    total_transactions: completedSales.length, total_revenue: +totalRevenue.toFixed(2), avg_basket: +avgBasket.toFixed(2),
    total_refunds: refundedSales.length, total_refund_value: +Math.abs(refundedSales.reduce((s: number, r: any) => s + Number(r.total_amount ?? 0), 0)).toFixed(2),
    total_voids: voidedSales.length,
    expected_cash: session.expected_cash_cents == null ? null : Number(session.expected_cash_cents) / 100,
    opening_float: Number(session.opening_float ?? 0), closing_float: Number(session.closing_float ?? 0),
    variance_cents: varianceCents, top_products: topProducts, payment_breakdown: payBreakdown,
    staff_on_shift: staffOnShift, aria_summary: ariaSummary,
    report_data: { session_id: body.session_id, shift_start: shiftStart, shift_end: shiftEnd, total_transactions: completedSales.length, total_revenue: +totalRevenue.toFixed(2) },
  }).select().single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ report, ok: true }, { status: 201 })
}

export const GET = withErrorCapture('pos/shift-reports', _GET)
export const POST = withBusinessContext('pos/shift-reports', _POST)
