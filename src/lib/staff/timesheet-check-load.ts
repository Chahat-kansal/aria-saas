/** TEAM-1 — the reads behind timesheet-check.ts, for a run of venue dates. Server only; the caller has checked the business. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { localWallClock } from './award-pay'
import { loadAwardContext } from './roster'
import { loadTeamDays, shiftForClockIn, type TeamDays } from './rostered'
import { mondayOf, venueDayWindow } from './schedule-week'
import { finishedLater, isFromPhone } from './time-clock'
import { checkSheet, markOverlaps, type Checked, type PayContext, type SheetIn } from './timesheet-check'

export interface CheckedDays { sheets: Checked[]; roster_published: boolean; team: TeamDays; pay: PayContext }

export async function loadCheckedDays(businessId: string, from: string, to: string, opts: { staffId?: string; now?: Date } = {}): Promise<CheckedDays> {
  const ctx = await loadAwardContext(businessId), tz = ctx.timezone as string
  const pay: PayContext = { awards: ctx.awards, state: ctx.state, timezone: tz }
  const w = venueDayWindow(from, to, tz)
  let q = supabaseAdmin.from('pos_timesheets').select('id,staff_member_id,staff_name,clock_in,clock_out,break_minutes,break_type,hours_worked,pay_rate_cents,approved,allowances')
    .eq('business_id', businessId).gte('clock_in', w.from).lte('clock_in', w.to)
  if (opts.staffId) q = q.eq('staff_member_id', opts.staffId)
  const [sheetQ, staffQ, team] = await Promise.all([
    q.order('clock_in').limit(1000),
    supabaseAdmin.from('staff_members').select('id,employment_type,pay_rate_cents').eq('business_id', businessId),
    loadTeamDays(businessId, addDaysYmd(from, -1), addDaysYmd(to, 1), tz),
  ])
  if (sheetQ.error) throw new Error('pos_timesheets read failed: ' + sheetQ.error.message)
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const staff = new Map(((staffQ.data ?? []) as Array<{ id: string; employment_type: string | null; pay_rate_cents: number | null }>).map(s => [s.id, s]))
  const rows: SheetIn[] = ((sheetQ.data ?? []) as Array<SheetIn & { allowances: unknown }>).map(({ allowances, ...s }) => ({ ...s, finish_entered_later: finishedLater(allowances), from_phone: isFromPhone(allowances) }))
  const published = team.shifts.filter(s => s.published)
  const now = (opts.now ?? new Date()).toISOString()
  const sheets = markOverlaps(rows, rows.map(s => {
    const wall = localWallClock(s.clock_in, tz), who = s.staff_member_id ? staff.get(s.staff_member_id) : undefined
    return checkSheet(s, shiftForClockIn(published, s.staff_member_id, wall), team.publishedWeeks.has(mondayOf(wall.slice(0, 10))), who?.employment_type ?? null, pay, now, who?.pay_rate_cents ?? null)
  }))
  return { sheets, roster_published: team.publishedWeeks.has(mondayOf(from)), team, pay }
}
