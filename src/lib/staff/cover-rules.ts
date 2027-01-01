/**
 * TEAM-3 — the owner's cover rules, kept in the existing pos_staffing_rules (one row an hour, per site), which the auto-built
 * week already reads. Nothing is deleted: a rule that is taken away becomes "0 people, nobody in particular". Server only.
 */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { toHours, type CoverRule, type HourRule } from './cover-rules-words'
export { toRules } from './cover-rules-words'

type Stored = HourRule & { id: string; outlet_id: string; area_id?: string | null }
/**
 * TEAM-7 — every rule on file, and whether a rule can be for one area yet. That column is docs/aria/ddl-pack/27_area_needs.sql: until it is
 * there, the read that names it is refused, so it is read without, and every rule is for the whole shop, as before.
 */
export async function readStaffingRules(businessId: string, outletId?: string | null): Promise<{ rows: Stored[]; by_area: boolean }> {
  const ask = (cols: string) => { let q = supabaseAdmin.from('pos_staffing_rules').select(cols).eq('business_id', businessId); if (outletId) q = q.eq('outlet_id', outletId); return allRows(q.order('id')) }
  const cols = 'id,outlet_id,day_of_week,hour_of_day,min_staff,required_role', first = await ask(cols + ',area_id')
  if (!first.error) return { rows: (first.data ?? []) as unknown as Stored[], by_area: true }
  if ((first.error as { code?: string }).code !== '42703' && !/area_id/.test(first.error.message)) throw new Error('pos_staffing_rules read failed: ' + first.error.message)
  const { data, error } = await ask(cols)
  if (error) throw new Error('pos_staffing_rules read failed: ' + error.message)
  return { rows: (data ?? []) as unknown as Stored[], by_area: false }
}
/** The whole shop's rules only: one area's rule is never one of them. */
export async function loadCoverHours(businessId: string, outletId?: string | null): Promise<Array<HourRule & { id: string; outlet_id: string }>> {
  return (await readStaffingRules(businessId, outletId)).rows.filter(r => !r.area_id)
}
/** Makes one site's rules say exactly this: the whole shop's, or one area's. Neither ever changes the other. The caller has checked the site and the area are theirs. */
export async function saveCover(businessId: string, outletId: string, rules: CoverRule[], areaId: string | null = null): Promise<void> {
  const all = await readStaffingRules(businessId, outletId)
  if (areaId && !all.by_area) throw new Error('People needed by area cannot be kept yet.')
  const rows = all.rows.filter(r => (r.area_id ?? null) === areaId), want = new Map(toHours(rules).map(h => [`${h.day_of_week}|${h.hour_of_day}`, h])), have = new Set<string>(), change = new Map<string, string[]>()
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
  const add = [...want].filter(([k]) => !have.has(k)).map(([, h]) => ({ business_id: businessId, outlet_id: outletId, ...h, ...(areaId ? { area_id: areaId } : {}) }))
  if (!add.length) return
  const { error } = await supabaseAdmin.from('pos_staffing_rules').insert(add)
  if (error) throw new Error('pos_staffing_rules write failed: ' + error.message)
}
