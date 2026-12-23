/**
 * TEAM-3 — the owner's cover rules, kept in the existing pos_staffing_rules (one row an hour, per site), which the auto-built
 * week already reads. Nothing is deleted: a rule that is taken away becomes "0 people, nobody in particular". Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { toHours, type CoverRule, type HourRule } from './cover-rules-words'
export { toRules } from './cover-rules-words'

export async function loadCoverHours(businessId: string, outletId?: string | null): Promise<Array<HourRule & { id: string; outlet_id: string }>> {
  let q = supabaseAdmin.from('pos_staffing_rules').select('id,outlet_id,day_of_week,hour_of_day,min_staff,required_role').eq('business_id', businessId)
  if (outletId) q = q.eq('outlet_id', outletId)
  const { data, error } = await q.limit(1000)
  if (error) throw new Error('pos_staffing_rules read failed: ' + error.message)
  return (data ?? []) as Array<HourRule & { id: string; outlet_id: string }>
}
/** Makes one site's rules say exactly this. The caller has checked the site is theirs. */
export async function saveCover(businessId: string, outletId: string, rules: CoverRule[]): Promise<void> {
  const rows = await loadCoverHours(businessId, outletId), want = new Map(toHours(rules).map(h => [`${h.day_of_week}|${h.hour_of_day}`, h])), have = new Set<string>(), change = new Map<string, string[]>()
  for (const r of rows) {
    const k = `${r.day_of_week}|${r.hour_of_day}`, w = want.get(k), min = w?.min_staff ?? 0, role = w?.required_role ?? null
    have.add(k)
    if (Number(r.min_staff) !== min || (r.required_role || null) !== role) { const v = JSON.stringify([min, role]); change.set(v, [...(change.get(v) ?? []), r.id]) }
  }
  for (const [v, ids] of change) {
    const [min_staff, required_role] = JSON.parse(v) as [number, string | null]
    const { error } = await supabaseAdmin.from('pos_staffing_rules').update({ min_staff, required_role }).eq('business_id', businessId).in('id', ids)
    if (error) throw new Error('pos_staffing_rules write failed: ' + error.message)
  }
  const add = [...want].filter(([k]) => !have.has(k)).map(([, h]) => ({ business_id: businessId, outlet_id: outletId, ...h }))
  if (!add.length) return
  const { error } = await supabaseAdmin.from('pos_staffing_rules').insert(add)
  if (error) throw new Error('pos_staffing_rules write failed: ' + error.message)
}
