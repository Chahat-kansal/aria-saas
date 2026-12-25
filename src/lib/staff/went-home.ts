/**
 * TEAM-7 — SOMEONE GOES HOME SICK PART-WAY. Three facts, in the order they are certain: the clock stops at the real time, their shift ends at that
 * same minute, and the hours left become an open shift. If the roster cannot be changed the clock-out still stands and the owner is told.
 * Nobody is messaged. Server only; the caller has checked the owner.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { localWallClock } from './award-pay'
import type { ShiftEntry } from './roster'
import type { Author } from './roster-history'
import { editWeek } from './roster-store'
import { mondayOf } from './schedule-week'
import { addTimeOff } from './shift-actions'
import { loadPicture, openShiftRows, person, reprice, totalsFor, type Done } from './shift-requests-store'
import { runClock } from './time-clock'
import { SMALLEST } from './shift-parts'
import { cutShift } from './time-off'

const ms = (t: string) => Date.parse(t.slice(0, 16) + ':00Z')
export interface WentHome { /** Venue HH:MM they were clocked out. */ out: string; open_ids: string[]; open: number; /** What could not be done, in words. */ missed: string[]; /** Leave recorded. */ recorded: boolean }
/** The shift as it was worked: it ends at `now`. Under 15 minutes is not a shift, so it stands marked absent instead. */
export function endedAt(s: ShiftEntry, now: string, at: string, by: string): ShiftEntry {
  const kept = cutShift(s, ms(s.start_time), Math.min(ms(now), ms(s.end_time)))
  return kept ? { ...kept, confirmed_by_staff: false, answered_at: null } : { ...s, absent: { reason: 'Went home sick', at, by }, declined_at: at, decline_reason: 'Went home sick', confirmed_by_staff: false }
}

export async function sendHome(businessId: string, ask: { staff_id: string; shift_id: string | null; week_start: string | null; record: boolean }, by: Author, now = new Date()): Promise<Done<WentHome>> {
  const who = await person(businessId, ask.staff_id)
  if (!who) return { ok: false, error: 'That person is not on the active team.', status: 404 }
  const c = await runClock({ business_id: businessId, staff_member_id: who.id }, { action: 'out' }, now, { extra: [{ type: 'went_home', at: now.toISOString(), by_name: by.name }] })
  if (!c.ok) return { ok: false, error: c.error.startsWith('You are not') ? `${who.name} is not on the clock any more.` : c.error, status: c.status }
  const pic = await loadPicture(businessId), wall = localWallClock(now.toISOString(), pic.timezone), out: WentHome = { out: wall.slice(11, 16), open_ids: [], open: 0, missed: [], recorded: false }
  if (!ask.shift_id || !ask.week_start) return { ok: true, ...out }
  let was: ShiftEntry | null = null
  const r = await editWeek(supabaseAdmin, businessId, mondayOf(ask.week_start.slice(0, 10)), pic.timezone, ask.shift_id, async shifts => {
    const s = shifts.find(x => x.id === ask.shift_id)
    if (!s || s.staff_member_id !== who.id || s.absent) return { error: 'that shift has changed' }
    if (ms(wall) >= ms(s.end_time)) return shifts      // it was over anyway
    was = s
    const next = endedAt(s, wall, now.toISOString(), by.name), priced = next.absent ? next : await reprice(businessId, next, shifts)
    return shifts.map(x => (x === s ? priced : x))
  }, totalsFor(pic.timezone), by)
  if (!r.ok) { out.missed.push(`The roster still shows the whole shift: ${r.error}`); return { ok: true, ...out } }
  const s = was as ShiftEntry | null
  if (!s) return { ok: true, ...out }
  const from = ms(wall) > ms(s.start_time) ? wall : s.start_time, left = (ms(s.end_time) - ms(from)) / 60_000
  if (left >= SMALLEST) {
    // The break stays with the hours it falls in, by the same rule that cuts a shift for time off.
    const made = await openShiftRows(businessId, [{ date: from.slice(0, 10), start: from.slice(11, 16), end: s.end_time.slice(11, 16), break_minutes: Number(cutShift(s, ms(from), ms(s.end_time))?.break_minutes) || 0, role: s.role ?? null, notes: null, outlet_id: s.outlet_id ?? null }])
    if (made.ok) { out.open_ids = made.ids; out.open = made.ids.length } else { out.open = -1; out.missed.push('The open shift for the rest could not be made.'); console.error('[went-home] open shift:', made.error) }
  }
  if (ask.record && left > 0) {
    const day = from.slice(0, 10)
    if (s.end_time.slice(0, 10) !== day) out.missed.push('The time off was not recorded: it runs past midnight. Add it on the Leave page.')
    else { const l = await addTimeOff(businessId, { staff_id: who.id, from: day, to: day, leave_type: 'sick', part: { from: from.slice(11, 16), to: s.end_time.slice(11, 16) }, note: 'Went home sick', days: null }, by); if (l.ok) out.recorded = true; else out.missed.push('The time off was not recorded: ' + l.error) }
  }
  return { ok: true, ...out }
}
