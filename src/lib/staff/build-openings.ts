/**
 * TEAM-7 — the hours Aria's build could not cover, as open shifts. There is one list per site and week: this makes it say exactly what the
 * build said, so building again replaces the old list, and undoing the build puts back the list there was before. An open shift the owner
 * made, or one somebody has already asked for, is never touched. Staff do not see these until the week is published (rostered.ts). Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { addDaysYmd, toAESTStart } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { naiveWall, shiftInstant } from './roster-shape'
import { mondayOf } from './schedule-week'
import type { Opening } from './scheduler'

const key = (o: Pick<Opening, 'date' | 'start' | 'end' | 'area_id'>) => [o.date, o.start, o.end, o.area_id ?? ''].join('|')
export async function setBuildOpenings(businessId: string, outletId: string | null, week: string, want: Opening[]): Promise<{ made: number; removed: number; /** What was there before, to put back. */ before: Opening[] }> {
  const tz = await resolveBusinessTimezone(businessId), from = mondayOf(week), to = addDaysYmd(from, 7)
  let q = supabaseAdmin.from('staff_shifts').select('id,start_time,end_time,break_minutes,area_id,staff_member_id').eq('business_id', businessId).eq('status', 'open').eq('ai_generated', true).gte('start_time', toAESTStart(from, tz)).lt('start_time', toAESTStart(to, tz))
  if (outletId) q = q.eq('outlet_id', outletId)
  const { data, error } = await allRows(q.order('id'))
  if (error) throw new Error('staff_shifts read failed: ' + error.message)
  const rows = ((data ?? []) as Array<{ id: string; start_time: string; end_time: string; break_minutes: number | null; area_id: string | null; staff_member_id: string | null }>).filter(r => !r.staff_member_id).map(r => { const a = naiveWall(r.start_time, tz), z = naiveWall(r.end_time, tz); return { id: r.id, o: { date: a.slice(0, 10), start: a.slice(11, 16), end: z.slice(11, 16), break_minutes: Number(r.break_minutes) || 0, area_id: r.area_id ?? null } } })
  const left = new Map<string, Opening[]>()
  for (const o of want.filter(o => mondayOf(o.date) === from)) left.set(key(o), [...(left.get(key(o)) ?? []), o])
  const extra = rows.filter(r => { const l = left.get(key(r.o)); if (!l?.length) return true; l.pop(); return false })
  // Somebody has asked for it: it is between them and the owner now.
  const { data: asks, error: askErr } = extra.length ? await supabaseAdmin.from('shift_swaps').select('notes').eq('business_id', businessId).eq('status', 'pending') : { data: [], error: null }
  if (askErr) throw new Error('shift_swaps read failed: ' + askErr.message)
  const asked = ((asks ?? []) as Array<{ notes: string | null }>).map(a => a.notes ?? ''), drop = extra.filter(r => !asked.some(n => n.includes(r.id)))
  const add = [...left.values()].flat()
  if (add.length) {
    const { error: e } = await supabaseAdmin.from('staff_shifts').insert(add.map(o => ({
      business_id: businessId, staff_member_id: null, staff_name: null, shift_date: o.date, start_time: shiftInstant(`${o.date}T${o.start}`, tz).toISOString(), end_time: shiftInstant(`${o.end <= o.start ? addDaysYmd(o.date, 1) : o.date}T${o.end}`, tz).toISOString(),
      role: null, status: 'open', notes: null, ...(outletId ? { outlet_id: outletId } : {}), ...(o.area_id ? { area_id: o.area_id } : {}), break_minutes: o.break_minutes, ai_generated: true,
    })))
    if (e) throw new Error('staff_shifts write failed: ' + e.message)
  }
  if (drop.length) {
    const { error: e } = await supabaseAdmin.from('staff_shifts').update({ status: 'cancelled', updated_at: new Date().toISOString() }).in('id', drop.map(r => r.id)).eq('business_id', businessId).eq('status', 'open')
    if (e) throw new Error('staff_shifts write failed: ' + e.message)
  }
  return { made: add.length, removed: drop.length, before: rows.map(r => r.o) }
}
