/**
 * TEAM-3 — timesheets that approve themselves, on the owner's rule. OFF until the owner switches it on and picks a tolerance.
 *
 * A finished timesheet approves itself only when it matches a published shift, its start and finish are each within the
 * tolerance of that shift, nothing else is wrong (a break where one was due, a pay rate, no overlap, clocked out at the
 * time rather than typed in later), it finished at least an hour ago, and approving it would not take the person past 38
 * hours in the week. Overtime always waits for a person. The hours approved are the hours clocked: never trimmed to the roster.
 * Each one is marked on the timesheet ("Approved by your rule") with no person's name, so it never reads as someone's decision.
 */
import { allRowsFor } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { mondayOf, venueToday } from './schedule-week'
import { loadCheckedDays } from './timesheet-check-load'
import { autoApprovable, type Checked } from './timesheet-check'
import { entriesOf } from './time-clock'
import { loadTeamRules } from './team-rules'
import { questionWords } from './timesheet-query'
import { claimsOn } from './hours-claims'

export const SETTLE_MIN = 60
export interface AutoRun { on: boolean; approved: number; left: number; ids: string[] }

/** Which of these may approve themselves. Pure: the caller supplies when each finished. */
export function pickAuto(sheets: Checked[], finishedAt: Record<string, string | null>, toleranceMin: number, now: string): string[] {
  const weekHours = new Map<string, number>()
  for (const s of sheets) if (s.staff_member_id && s.hours != null) { const k = s.staff_member_id + mondayOf(s.date); weekHours.set(k, (weekHours.get(k) ?? 0) + s.hours) }
  return sheets.filter(s => {
    const out = finishedAt[s.id]
    if (!out || Date.parse(now) - Date.parse(out) < SETTLE_MIN * 60_000 || !s.staff_member_id) return false
    if ((weekHours.get(s.staff_member_id + mondayOf(s.date)) ?? 0) > 38 + 1e-9) return false
    return autoApprovable(s, toleranceMin)
  }).map(s => s.id)
}

export async function runAutoApprove(businessId: string, now = new Date()): Promise<AutoRun> {
  const rules = await loadTeamRules(businessId)
  if (!rules.timesheet_auto_approve || rules.timesheet_tolerance_min <= 0) return { on: false, approved: 0, left: 0, ids: [] }
  const today = venueToday(await resolveBusinessTimezone(businessId), now), from = mondayOf(addDaysYmd(today, -7))
  const { sheets } = await loadCheckedDays(businessId, from, today, { now })
  const waiting = sheets.filter(s => !s.approved && !s.running)
  if (!waiting.length) return { on: true, approved: 0, left: 0, ids: [] }
  const { data, error } = await allRowsFor(waiting.map(s => s.id), some => supabaseAdmin.from('pos_timesheets').select('id,clock_out,allowances,updated_at,approved_at,staff_confirmed_at').eq('business_id', businessId).in('id', some).order('id'))
  if (error) throw new Error('pos_timesheets read failed: ' + error.message)
  const rows = new Map(((data ?? []) as Array<{ id: string; clock_out: string | null; allowances: unknown; updated_at: string }>).map(r => [r.id, r]))
  const ids = pickAuto(sheets, Object.fromEntries([...rows].map(([id, r]) => [id, r.clock_out])), rules.timesheet_tolerance_min, now.toISOString())
  const at = now.toISOString(), done: string[] = []
  for (const id of ids) {
    const row = rows.get(id)
    // TEAM-2's hold: a question about the hours, open or answered, waits for the owner. Checked on this later read as well, and the
    // write below only lands if the row has not changed since, so a question asked in between is neither skipped nor wiped.
    if (!row || questionWords(row.allowances) || claimsOn(row).some(c => c.state === 'waiting')) continue
    // One at a time, each guarded on still being unapproved: a person who got there first wins.
    const w = await supabaseAdmin.from('pos_timesheets')
      .update({ approved: true, approved_at: at, status: 'approved', updated_at: at, allowances: [...entriesOf(row.allowances), { type: 'auto_approved', at, tolerance_min: rules.timesheet_tolerance_min }] })
      .eq('id', id).eq('business_id', businessId).eq('approved', false).eq('updated_at', row.updated_at).not('clock_out', 'is', null).select('id')
    if (w.error) throw new Error('pos_timesheets write failed: ' + w.error.message)
    if ((w.data ?? []).length) done.push(id)
  }
  return { on: true, approved: done.length, left: waiting.length - done.length, ids: done }
}
