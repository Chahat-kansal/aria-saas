/** TEAM-7 jobs 8 and 9 — asked by both routes that remove a timesheet, before they do. Server only; the caller has checked it is the owner. */
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from './award-pay'
import { lockedWhy } from './payroll-periods'
import { writeEdits } from './timesheet-edits'
import { unconfirmWeek } from './hours-claims'

/**
 * A closed or paid timesheet is not removed. Any other leaves its record behind first: what it said, who removed it and when.
 * The record is written BEFORE the removal, because afterwards there would be nothing left to describe if the write failed.
 * null = go ahead (an id that is not found is left to the route to answer).
 */
export async function beforeRemoving(businessId: string, sheetId: string, by: string): Promise<NextResponse | null> {
  const { data, error } = await supabaseAdmin.from('pos_timesheets').select('id,staff_member_id,clock_in,clock_out,break_minutes,payroll_run_id').eq('id', sheetId).eq('business_id', businessId).limit(1).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const s = data as { staff_member_id: string | null; clock_in: string; clock_out: string | null; break_minutes: number | null; payroll_run_id: string | null } | null
  if (!s) return null
  const tz = await resolveBusinessTimezone(businessId), wall = localWallClock(s.clock_in, tz)
  const why = await lockedWhy(businessId, s, [wall.slice(0, 10)])
  if (why) return NextResponse.json({ error: why, code: 'locked' }, { status: 409 })
  const failed = await writeEdits(businessId, {
    sheetId, staffId: s.staff_member_id, by, byName: 'The owner', at: new Date().toISOString(), reason: null,
    changes: [{ field: 'removed', old: `${wall.slice(0, 10)} ${wall.slice(11, 16)} to ${s.clock_out ? localWallClock(s.clock_out, tz).slice(11, 16) : 'no finish'}, ${Number(s.break_minutes) || 0} min break`, new: null }],
  })
  // TEAM-8 — they confirmed a week that had this in it.
  if (!failed && s.staff_member_id) { const e = await unconfirmWeek(businessId, s.staff_member_id, wall.slice(0, 10), tz); if (e) return NextResponse.json({ error: 'Not deleted: their confirmation of the week could not be taken off. Try again.' }, { status: 500 }) }
  return failed ? NextResponse.json({ error: 'Not deleted: the record of it could not be kept. Try again.' }, { status: 500 }) : null
}
