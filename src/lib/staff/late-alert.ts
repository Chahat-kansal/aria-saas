/**
 * TEAM-3 — "Sam has not clocked in", on the owner's phone while it can still be fixed. OFF until the owner switches it on. Uses the
 * one owner push (notifyOwner), so it keeps its quiet hours and tells the owner once for each shift, ever. Server only.
 */
import { allRows } from '@/lib/pos/read-all'
import { notifyOwner } from '@/lib/push/notifyOwner'
import { runKey } from '@/lib/aria/proactive/run-key'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { lateShifts } from './attention'
import { shiftInstant } from './roster-shape'
import { loadPicture } from './shift-requests-store'
import { loadTeamRules } from './team-rules'
import { loadCheckedDays } from './timesheet-check-load'

/** After two hours it is no longer news, and an alert switched on mid-shift must not list the whole morning. */
const NEWS_MIN = 120

export async function venuesWantingLateAlerts(): Promise<string[]> {
  const { data, error } = await allRows(supabaseAdmin.from('agent_settings').select('business_id').eq('agent_type', 'team_rules').eq('config->>tell_owner_late', 'true').order('business_id'))
  if (error) throw new Error('agent_settings read failed: ' + error.message)
  return [...new Set(((data ?? []) as Array<{ business_id: string }>).map(r => r.business_id))]
}
const clock = (naive: string) => { const h = Number(naive.slice(11, 13)), m = naive.slice(14, 16); return `${h % 12 || 12}${m === '00' ? '' : ':' + m} ${h < 12 ? 'am' : 'pm'}` }

export async function tellOwnerLate(businessId: string, now = new Date()): Promise<number> {
  if (!(await loadTeamRules(businessId)).tell_owner_late) return 0
  const pic = await loadPicture(businessId, undefined, undefined, now), tz = pic.timezone, t = now.getTime()
  const { sheets } = await loadCheckedDays(businessId, addDaysYmd(pic.today, -14), pic.today, { now })
  if (!sheets.length) return 0   // Nobody clocks in here, so nobody is late.
  const fresh = pic.days.shifts.filter(s => s.published && s.staff_member_id && shiftInstant(s.end_time, tz).getTime() > t && t - shiftInstant(s.start_time, tz).getTime() <= NEWS_MIN * 60_000)
  let told = 0
  for (const s of lateShifts(fresh, sheets.filter(c => c.date >= addDaysYmd(pic.today, -1)), t, tz)) {
    const r = await notifyOwner({
      business_id: businessId, subject_type: 'decision', reason: 'decision_waiting', subject_id: runKey(businessId, 'late', s.staff_member_id, s.start_time),
      title: `${s.staff_name} has not clocked in`, body: `They were due at ${clock(s.start_time)}. Open Staff to call them or find cover.`, url: '/dashboard/staff',
      weight: 'high', // V12 — it is only useful now
    })
    if (r.status === 'sent') told++
  }
  return told
}
