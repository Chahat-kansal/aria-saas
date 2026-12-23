/**
 * TEAM-3 — what is moving next week's sales forecast, by day: weather, school holidays, local events. Reads what the forecast job
 * stored; works nothing out afresh. The sizes are the forecast's own standing assumptions, not measured at this shop, and the
 * screen says so. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'

export interface DayOutlook { date: string; reasons: Array<{ what: 'weather' | 'school holidays' | 'a local event'; pct: number }> }
interface HourRow { forecast_date: string; predicted_revenue: number | string | null; weather_adjustment_pct: number | string | null; event_adjustment_pct: number | string | null; school_holiday_adjustment_pct: number | string | null }

/** An hour counts by how much it usually sells: rain at 3 am moves nothing. A day with no usual sales says nothing. */
export function dayOutlook(rows: HourRow[]): DayOutlook[] {
  const days = new Map<string, HourRow[]>()
  for (const r of rows) days.set(r.forecast_date, [...(days.get(r.forecast_date) ?? []), r])
  return [...days].sort(([a], [b]) => a.localeCompare(b)).flatMap(([date, hours]) => {
    const base = hours.reduce((t, h) => t + (Number(h.predicted_revenue) || 0), 0)
    if (base <= 0) return []
    const of = (k: 'weather_adjustment_pct' | 'event_adjustment_pct' | 'school_holiday_adjustment_pct') => Math.round(hours.reduce((t, h) => t + (Number(h.predicted_revenue) || 0) * (Number(h[k]) || 0), 0) / base)
    const reasons = ([['weather', of('weather_adjustment_pct')], ['school holidays', of('school_holiday_adjustment_pct')], ['a local event', of('event_adjustment_pct')]] as const).filter(([, pct]) => pct !== 0).map(([what, pct]) => ({ what, pct }))
    return reasons.length ? [{ date, reasons }] : []
  })
}
export async function loadOutlook(businessId: string, from: string, to: string): Promise<DayOutlook[]> {
  const { data, error } = await supabaseAdmin.from('labour_demand_forecast').select('forecast_date,predicted_revenue,weather_adjustment_pct,event_adjustment_pct,school_holiday_adjustment_pct').eq('business_id', businessId).gte('forecast_date', from).lte('forecast_date', to).limit(400)
  if (error) throw new Error('labour_demand_forecast read failed: ' + error.message)
  return dayOutlook((data ?? []) as HourRow[])
}
