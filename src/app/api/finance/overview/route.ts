export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { allRows, orStop } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { todayAEST, toAESTStart, toAESTEnd } from '@/lib/date-au'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ from: z.string().optional(), to: z.string().optional() }).passthrough()

// WIRE-4 — owner finance overview (read-only). P&L is COMPUTED on demand (not stored); cash
// forecast / reconciliations / expense anomalies are read from the tables the recon agent fills.
// COGS + operating expenses use business_expenses.expense_date (canonical, not `date`).
// Labour uses the SAME basis as WIRE-3 (pos_timesheets total_pay_cents ?? pay_rate_cents×hours).

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

const SUPPLIER_CAT = (c: string) => /supplier|stock|cogs|inventory|ingredient|produce/i.test(c)

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ empty: true })
  const db = supabaseAdmin

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  // FIX-HONESTY-1 — the range was UTC: default dates from the server clock and day boundaries at UTC
  // midnight, so a Melbourne sale at 9am landed on the previous day and the default "today" was
  // yesterday until ~11am. Dates are now the venue's calendar days, bounded at local midnight.
  const { data: tzRow, error: tzErr } = await db.from('businesses').select('timezone').eq('id', bid).maybeSingle()
  // A failed read falls back to the date-au default zone (Melbourne) — logged, never silent.
  if (tzErr) console.error('[finance/overview] timezone read failed; using default zone', tzErr.message)
  const tz = (tzRow as { timezone?: string | null } | null)?.timezone ?? null
  const today = todayAEST(tz)
  const from = searchParams.get('from') ?? today.slice(0, 8) + '01'
  const to = searchParams.get('to') ?? today
  const fromIso = toAESTStart(from, tz), toIso = toAESTEnd(to, tz)

  const [salesQ, tsQ, expQ, extQ, forecastQ, reconQ, anomQ] = await Promise.all([
    orStop(allRows(db.from('pos_sales').select('total_amount').eq('business_id', bid).eq('status', 'completed').gte('created_at', fromIso).lte('created_at', toIso).order('id'))),
    orStop(allRows(db.from('pos_timesheets').select('hours_worked, total_pay_cents, pay_rate_cents').eq('business_id', bid).gte('clock_in', fromIso).lte('clock_in', toIso).order('id'))),
    orStop(allRows(db.from('business_expenses').select('amount, category, label').eq('business_id', bid).gte('expense_date', from).lte('expense_date', to).order('id'))),
    db.from('aria_external_costs').select('cost_cents').eq('business_id', bid).gte('created_at', fromIso).lte('created_at', toIso),
    db.from('cash_flow_forecasts').select('*').eq('business_id', bid).order('forecast_week', { ascending: false }).limit(1),
    db.from('daily_reconciliations').select('recon_date, pos_sales_total, pos_cash_total, pos_card_total, pos_other_total, variance_amount, variance_pct, status, bank_data_source, notes').eq('business_id', bid).order('recon_date', { ascending: false }).limit(14),
    db.from('expense_anomalies').select('expense_category, expense_description, amount, expected_range_low, expected_range_high, deviation_pct, possible_causes, status, created_at').eq('business_id', bid).eq('status', 'open').order('created_at', { ascending: false }).limit(20),
  ])

  const revenue = (salesQ.data ?? []).reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
  const labour = (tsQ.data ?? []).reduce((s, t) => s + Number(t.total_pay_cents ?? (Number(t.pay_rate_cents ?? 0) * Number(t.hours_worked ?? 0))), 0) / 100
  let cogs = 0, opex = 0
  for (const e of expQ.data ?? []) { const amt = Number(e.amount ?? 0); if (SUPPLIER_CAT(String(e.category ?? ''))) cogs += amt; else opex += amt }
  const externalCosts = (extQ.data ?? []).reduce((s, r) => s + Number(r.cost_cents ?? 0), 0) / 100

  const r2 = (n: number) => Math.round(n * 100) / 100
  const grossProfit = revenue - cogs
  const netProfit = grossProfit - labour - opex - externalCosts
  const pnl = {
    period: { from, to },
    revenue: r2(revenue), cogs: r2(cogs), gross_profit: r2(grossProfit),
    gross_margin_pct: revenue > 0 ? Math.round((grossProfit / revenue) * 1000) / 10 : null,
    labour: r2(labour), operating_expenses: r2(opex), external_ai_costs: r2(externalCosts),
    // FIX-HONESTY-1 (additive) — false when no external-cost row exists in the range, so the page can
    // say "not tracked" instead of presenting $0.00 as a measured cost.
    external_costs_tracked: (extQ.data ?? []).length > 0,
    net_profit: r2(netProfit),
    net_margin_pct: revenue > 0 ? Math.round((netProfit / revenue) * 1000) / 10 : null,
    labour_pct: revenue > 0 ? Math.round((labour / revenue) * 1000) / 10 : null,
  }

  return NextResponse.json({
    empty: false,
    pnl,
    cash_forecast: (forecastQ.data ?? [])[0] ?? null,
    reconciliations: reconQ.data ?? [],
    anomalies: anomQ.data ?? [],
  })
}

export const GET = withErrorCapture('finance/overview', _GET)
