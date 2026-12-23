export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { loadTeamDays } from '@/lib/staff/rostered'
import { ratesOnFile, teamRate } from '@/lib/staff/rates-on-file'
import { venueToday } from '@/lib/staff/schedule-week'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ days: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const days = Math.min(14, Math.max(1, parseInt(searchParams.get('days') ?? '7') || 7))

  const { data: biz, error: bizErr } = await supabaseAdmin
    .from('businesses')
    .select('id')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle()
  if (bizErr) { console.error('[labour/forecast] business read failed:', bizErr.message); return NextResponse.json({ error: 'Could not load your business' }, { status: 500 }) }
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  // LABOUR-TRUTH-1 — this counted FUTURE clock-ins as the roster (there cannot be any), turned a missing forecast into "0 needed",
  // priced every spare hour at $25 and called 15% of sales "at risk". Now: published shifts, real rates, and null for what is not known.
  const tz = await resolveBusinessTimezone(biz.id), today = venueToday(tz), last = addDaysYmd(today, days)
  const [{ data: forecasts, error }, team, people, past] = await Promise.all([
    supabaseAdmin
      .from('labour_demand_forecast')
      .select('forecast_date,hour_of_day,required_staff_count,adjusted_predicted_revenue,actual_staff_count,actual_revenue,optimal_labour_cost')
      .eq('business_id', biz.id)
      .gte('forecast_date', today)
      .lte('forecast_date', last)
      .order('forecast_date')
      .order('hour_of_day'),
    loadTeamDays(biz.id, addDaysYmd(today, -1), last, tz),
    ratesOnFile(biz.id, new Date(), tz),
    // Accuracy last 7 days
    supabaseAdmin
      .from('labour_demand_forecast')
      .select('forecast_accuracy_pct')
      .eq('business_id', biz.id)
      .gte('forecast_date', addDaysYmd(today, -7))
      .lt('forecast_date', today)
      .not('forecast_accuracy_pct', 'is', null),
  ])
  const failed = error ?? past.error
  if (failed) { console.error('[labour/forecast] read failed:', failed.message); return NextResponse.json({ error: failed.message }, { status: 500 }) }

  const pay = teamRate(people), num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
  const shifts = team.shifts.filter(s => s.published && !s.declined_at)
  const monday = (ymd: string) => addDaysYmd(ymd, -((new Date(ymd + 'T12:00:00Z').getUTCDay() + 6) % 7))

  // Group by date
  const byDate: Record<string, Array<{ hour: number; required_staff: number | null; rostered_staff: number | null; gap: number | null; adjusted_revenue: number | null; optimal_labour_cost: number | null }>> = {}
  let totalOverstaffed = 0, totalUnderstaffed = 0, spare = 0

  for (const f of forecasts ?? []) {
    const dateStr = String(f.forecast_date), hh = String(f.hour_of_day).padStart(2, '0')
    // A week with no published roster has no headcount to compare with. A day nobody is rostered is a closed day, not a gap.
    const dayOn = shifts.some(s => s.start_time.slice(0, 10) === dateStr)
    const rostered = team.publishedWeeks.has(monday(dateStr)) ? new Set(shifts.filter(s => s.start_time < `${dateStr}T${hh}:59` && s.end_time > `${dateStr}T${hh}:00`).map(s => s.staff_member_id)).size : null
    const required = num(f.required_staff_count)
    const gap = rostered === null || required === null || !dayOn ? null : rostered - required
    if (!byDate[dateStr]) byDate[dateStr] = []
    byDate[dateStr].push({
      hour: f.hour_of_day,
      required_staff: required,
      rostered_staff: rostered,
      gap,
      adjusted_revenue: num(f.adjusted_predicted_revenue),
      optimal_labour_cost: num(f.optimal_labour_cost),
    })
    // Outside selling hours nobody is needed for sales, and whoever is on is setting up or closing, so neither counts.
    if (gap !== null && rostered! > 0 && required! > 0 && gap > 0) { totalOverstaffed++; spare += gap }
    else if (gap !== null && rostered! > 0 && gap < 0) totalUnderstaffed++
  }

  const accuracyValues = (past.data ?? []).map(f => Number(f.forecast_accuracy_pct))
  const avgAccuracy = accuracyValues.length > 0 ? accuracyValues.reduce((s, v) => s + v, 0) / accuracyValues.length : null

  return NextResponse.json({
    forecast: Object.entries(byDate).map(([date, hours]) => ({ date, hours })),
    gap_summary: {
      total_overstaffed_hours: totalOverstaffed,
      total_understaffed_hours: totalUnderstaffed,
      // At the average of the rates on file; null when nobody has one. `no_pay_rate` names who is left out of it.
      estimated_cost_waste: pay.cents === null ? null : Math.round(spare * pay.cents) / 100,
      no_pay_rate: pay.missing,
      // Nothing measures sales lost to a short shift, so there is no figure.
      estimated_revenue_risk: null,
    },
    forecast_accuracy_last_week: avgAccuracy !== null ? Math.round(avgAccuracy * 10) / 10 : null,
  })
}

export const GET = withErrorCapture('agents/labour/forecast', _GET)
