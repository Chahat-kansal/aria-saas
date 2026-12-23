/** TEAM-1 — the reads behind timesheet-check.ts, for a run of venue dates. Server only; the caller has checked the business. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { localWallClock } from './award-pay'
import { loadAwardContext } from './roster'
import { loadTeamDays, shiftForClockIn, type TeamDays } from './rostered'
import { mondayOf, venueDayWindow } from './schedule-week'
import { entriesOf, finishedLater, isFromPhone } from './time-clock'
import { buddySignals, clockIssues, type PunchFact } from './clock-checks'
import { questionWords } from './timesheet-query'
import { checkSheet, markOverlaps, markSignals, type Checked, type PayContext, type SheetIn } from './timesheet-check'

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
  const raw = (sheetQ.data ?? []) as Array<SheetIn & { allowances: unknown }>
  const rows: SheetIn[] = raw.map(({ allowances, ...s }) => ({ ...s, finish_entered_later: finishedLater(allowances), from_phone: isFromPhone(allowances), extra: [...clockIssues(allowances, tz), ...(questionWords(allowances) ? [{ kind: 'query' as const, text: questionWords(allowances)! }] : [])] }))
  const published = team.shifts.filter(s => s.published)
  const now = (opts.now ?? new Date()).toISOString()
  // TEAM-2 — the clock records as plain facts, for the questions worth asking (clock-checks.ts). No biometrics, no tracking.
  const punches: PunchFact[] = raw.flatMap(s => {
    if (!s.staff_member_id) return []
    const src = entriesOf(s.allowances).find(e => e.type === 'source') as { value?: string; device?: string } | undefined
    const wall = localWallClock(s.clock_in, tz), plan = shiftForClockIn(published, s.staff_member_id, wall)
    const base = { sheet_id: s.id, staff_member_id: s.staff_member_id, name: s.staff_name.split(' ')[0], source: (src?.value === 'phone' ? 'phone' : src?.value === 'kiosk' ? 'kiosk' : 'till') as PunchFact['source'], device: src?.device ?? null }
    return [{ ...base, action: 'in' as const, at: s.clock_in, wall, planned: plan ? plan.start_time.slice(11, 16) : null }, ...(s.clock_out ? [{ ...base, action: 'out' as const, at: s.clock_out, wall: localWallClock(s.clock_out, tz), planned: plan ? plan.end_time.slice(11, 16) : null }] : [])]
  })
  const sheets = markSignals(markOverlaps(rows, rows.map(s => {
    const wall = localWallClock(s.clock_in, tz), who = s.staff_member_id ? staff.get(s.staff_member_id) : undefined
    return checkSheet(s, shiftForClockIn(published, s.staff_member_id, wall), team.publishedWeeks.has(mondayOf(wall.slice(0, 10))), who?.employment_type ?? null, pay, now, who?.pay_rate_cents ?? null)
  })), buddySignals(punches))
  return { sheets, roster_published: team.publishedWeeks.has(mondayOf(from)), team, pay }
}
