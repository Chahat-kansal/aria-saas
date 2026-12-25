/**
 * TEAM-7 — the hours Aria's build could not cover, as open shifts. There is one list per site and week: this makes it say exactly what the
 * build said, so building again replaces the old list, and undoing the build puts back the list there was before. An open shift the owner
 * made, one somebody has already asked for, or one staff can already see, is never touched. A new one waits until the week is next published
 * (rostered.ts), like any other change, over a week that is already out as much as over a draft. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { addDaysYmd, toAESTStart } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { naiveWall, shiftInstant } from './roster-shape'
import { mondayOf } from './schedule-week'
import type { Opening } from './scheduler'

/** When this site's week last went out to staff. null = it is not out. */
export async function lastPublished(businessId: string, outletId: string | null, week: string): Promise<string | null> {
  let q = supabaseAdmin.from('pos_rosters').select('published,status,published_at').eq('business_id', businessId).eq('week_start', mondayOf(week))
  if (outletId) q = q.eq('outlet_id', outletId)
  const { data, error } = await q
  if (error) throw new Error('pos_rosters read failed: ' + error.message)
  return ((data ?? []) as Array<{ published: boolean | null; status: string | null; published_at: string | null }>).filter(r => (r.published === true || r.status === 'published') && r.published_at).map(r => r.published_at!).sort().pop() ?? null
}
/** Made before the week last went out, so staff have it in front of them. */
export const seenBefore = (createdAt: string, out: string | null) => out !== null && Date.parse(createdAt) <= Date.parse(out)
const key = (o: Pick<Opening, 'date' | 'start' | 'end' | 'area_id'>) => [o.date, o.start, o.end, o.area_id ?? ''].join('|')
export async function setBuildOpenings(businessId: string, outletId: string | null, week: string, want: Opening[]): Promise<{ made: number; removed: number; /** What was there before, to put back. */ before: Opening[] }> {
  const tz = await resolveBusinessTimezone(businessId), from = mondayOf(week), to = addDaysYmd(from, 7)
  const out = await lastPublished(businessId, outletId, from)
  let q = supabaseAdmin.from('staff_shifts').select('id,start_time,end_time,break_minutes,area_id,staff_member_id,created_at').eq('business_id', businessId).eq('status', 'open').eq('ai_generated', true).gte('start_time', toAESTStart(from, tz)).lt('start_time', toAESTStart(to, tz))
  if (outletId) q = q.eq('outlet_id', outletId)
  const { data, error } = await allRows(q.order('id'))
  if (error) throw new Error('staff_shifts read failed: ' + error.message)
  const rows = ((data ?? []) as Array<{ id: string; start_time: string; end_time: string; break_minutes: number | null; area_id: string | null; staff_member_id: string | null; created_at: string }>).filter(r => !r.staff_member_id).map(r => { const a = naiveWall(r.start_time, tz), z = naiveWall(r.end_time, tz); return { id: r.id, seen: seenBefore(r.created_at, out), o: { date: a.slice(0, 10), start: a.slice(11, 16), end: z.slice(11, 16), break_minutes: Number(r.break_minutes) || 0, area_id: r.area_id ?? null } } })
  const left = new Map<string, Opening[]>()
  for (const o of want.filter(o => mondayOf(o.date) === from)) left.set(key(o), [...(left.get(key(o)) ?? []), o])
  const extra = rows.filter(r => { if (r.seen) { left.get(key(r.o))?.pop(); return false }
    const l = left.get(key(r.o)); if (!l?.length) return true; l.pop(); return false })
  // Somebody has asked for it: it is between them and the owner now.
  const { data: asks, error: askErr } = extra.length ? await supabaseAdmin.from('shift_swaps').select('notes').eq('business_id', businessId).eq('status', 'pending') : { data: [], error: null }
  if (askErr) throw new Error('shift_swaps read failed: ' + askErr.message)
  const asked = ((asks ?? []) as Array<{ notes: string | null }>).map(a => a.notes ?? ''), drop = extra.filter(r => !asked.some(n => n.includes(r.id)))
  const add = [...left.values()].flat()
  if (add.length) {
    const { error: e } = await supabaseAdmin.from('staff_shifts').insert(add.map(o => ({
      business_id: businessId, staff_member_id: null, staff_name: null, shift_date: o.date, start_time: shiftInstant(`${o.date}T${o.start}`, tz).toISOString(), end_time: shiftInstant(`${o.end <= o.start ? addDaysYmd(o.date, 1) : o.date}T${o.end}`, tz).toISOString(),
      role: null, status: 'open', notes: null, ...(outletId ? { outlet_id: outletId } : {}), ...(o.area_id ? { area_id: o.area_id } : {}), break_minutes: o.break_minutes, ai_generated: true, created_at: new Date().toISOString(),   // the clock published_at is written by
    })))
    if (e) throw new Error('staff_shifts write failed: ' + e.message)
  }
  if (drop.length) {
    const { error: e } = await supabaseAdmin.from('staff_shifts').update({ status: 'cancelled', updated_at: new Date().toISOString() }).in('id', drop.map(r => r.id)).eq('business_id', businessId).eq('status', 'open')
    if (e) throw new Error('staff_shifts write failed: ' + e.message)
  }
  return { made: add.length, removed: drop.length, before: rows.map(r => r.o) }
}
