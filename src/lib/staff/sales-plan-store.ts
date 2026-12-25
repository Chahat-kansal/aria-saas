/** TEAM-7 — the stored half of the sales plan: the figures typed for a day, and the owner's own "sales per hour of work". Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'

export interface PlanRow { id: string; outlet_id: string | null; plan_date: string; forecast_amount: number | string | null; override_amount: number | string | null }
export const amount = (v: number | string | null | undefined) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))

export async function planRows(bid: string, from: string, to: string, outletId: string | null): Promise<PlanRow[]> {
  const q = supabaseAdmin.from('sales_plans').select('id,outlet_id,plan_date,forecast_amount,override_amount').eq('business_id', bid).gte('plan_date', from).lte('plan_date', to)
  const { data, error } = await (outletId ? q.eq('outlet_id', outletId) : q.is('outlet_id', null))
  if (error) throw new Error('sales_plans read failed: ' + error.message)
  return (data ?? []) as PlanRow[]
}
/** What the manager typed for a week, as the scheduler takes a forecast. Days with nothing typed are left out. */
export async function typedForecast(bid: string, week: string, outletId: string | null): Promise<Array<{ date: string; predicted_revenue: number }>> {
  return (await planRows(bid, week, addDaysYmd(week, 6), outletId)).flatMap(r => { const a = amount(r.override_amount); return a === null ? [] : [{ date: r.plan_date.slice(0, 10), predicted_revenue: a }] })
}

const KEY = 'target_revenue_per_staff_hour'
/**
 * Sales one hour of work should bring in: the setting the auto-built week and the labour agent already read; nothing could set it. null clears it.
 * The row also says whether that agent runs, and no row means it does, so a new row is made switched on and an existing one keeps what it says.
 */
export async function saveSalesPerHour(bid: string, dollars: number | null): Promise<string | null> {
  for (let i = 0; i < 3; i++) {
    const { data, error } = await supabaseAdmin.from('agent_settings').select('config,updated_at').eq('business_id', bid).eq('agent_type', 'labour_optimisation').limit(1).maybeSingle()
    if (error) return error.message
    const row = data as { config: Record<string, unknown> | null; updated_at: string | null } | null, { [KEY]: _was, ...rest } = row?.config ?? {}, config = dollars === null ? rest : { ...rest, [KEY]: dollars }, updated_at = new Date().toISOString()
    if (!row) {
      if (dollars === null) return null
      const { error: e } = await supabaseAdmin.from('agent_settings').insert({ business_id: bid, agent_type: 'labour_optimisation', enabled: true, config, updated_at })
      if (!e) return null
      if (e.code !== '23505') return e.message
      continue
    }
    const q = supabaseAdmin.from('agent_settings').update({ config, updated_at }).eq('business_id', bid).eq('agent_type', 'labour_optimisation')
    const w = await (row.updated_at ? q.eq('updated_at', row.updated_at) : q.is('updated_at', null)).select('business_id')
    if (w.error) return w.error.message
    if ((w.data ?? []).length === 1) return null
  }
  return 'Someone else changed this at the same moment. Try again.'
}
