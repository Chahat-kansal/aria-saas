/** TEAM-1 — the reads behind timesheet-check.ts, for a run of venue dates. Server only; the caller has checked the business. */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { localWallClock } from './award-pay'
import { loadAwardContext, loadPayPersons } from './roster'
import { loadAbsences, loadTeamDays, shiftForClockIn, type TeamDays } from './rostered'
import type { Absent } from './timesheet-exceptions'
import { mondayOf, venueDayWindow } from './schedule-week'
import { entriesOf, finishedLater, isFromPhone } from './time-clock'
import { visits } from './engagements'
import { weekSoFar } from './week-hours'
import { ruleLines } from './clock-rules'
import { buddySignals, clockIssues, type PunchFact } from './clock-checks'
import { questionWords } from './timesheet-query'
import { claimsOn, claimWords, type ClaimRow } from './hours-claims'
import { checkSheet, markOverlaps, markSignals, type Checked, type PayContext, type SheetIn } from './timesheet-check'

export interface CheckedDays { sheets: Checked[]; roster_published: boolean; team: TeamDays; pay: PayContext; /** TEAM-7 — published shifts that have finished with no clock-in against them, and no approved leave that day. */ absent: Absent[] }

export async function loadCheckedDays(businessId: string, from: string, to: string, opts: { staffId?: string; now?: Date } = {}): Promise<CheckedDays> {
  const ctx = await loadAwardContext(businessId), tz = ctx.timezone as string
  const pay: PayContext = { awards: ctx.awards, state: ctx.state, timezone: tz }
  // TEAM-7 (bar 24) — read from the Monday, whatever day was asked for: overtime depends on what was already worked that week.
  const w = venueDayWindow(mondayOf(from), to, tz), asked = Date.parse(venueDayWindow(from, to, tz).from)
  let q = supabaseAdmin.from('pos_timesheets').select('id,staff_member_id,staff_name,clock_in,clock_out,break_minutes,break_type,hours_worked,pay_rate_cents,approved,approved_at,staff_confirmed_at,allowances')
    .eq('business_id', businessId).gte('clock_in', w.from).lte('clock_in', w.to)
  if (opts.staffId) q = q.eq('staff_member_id', opts.staffId)
  const [sheetQ, staffQ, team] = await Promise.all([
    allRows(q.order('clock_in').order('id')),
    supabaseAdmin.from('staff_members').select('id,employment_type,pay_rate_cents,department').eq('business_id', businessId),
    loadTeamDays(businessId, addDaysYmd(from, -1), addDaysYmd(to, 1), tz),
  ])
  if (sheetQ.error) throw new Error('pos_timesheets read failed: ' + sheetQ.error.message)
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const staff = new Map(((staffQ.data ?? []) as Array<{ id: string; employment_type: string | null; pay_rate_cents: number | null; department?: string | null }>).map(s => [s.id, s]))
  const all = (sheetQ.data ?? []) as Array<SheetIn & { allowances: unknown }>, raw = all.filter(s => Date.parse(s.clock_in) >= asked)
  // TEAM-8 — what the person says is wrong, still waiting. A missing day kept on another day's timesheet is dealt with once that day is there.
  const dayAt = (s: { clock_in: string }) => localWallClock(s.clock_in, tz).slice(0, 10)
  const wrong = (s: SheetIn & ClaimRow) => claimsOn(s).filter(c => c.state === 'waiting' && (c.day === dayAt(s) || !all.some(o => o.id !== s.id && o.staff_member_id === s.staff_member_id && dayAt(o) === c.day))).map(c => ({ kind: 'wrong' as const, text: claimWords(c, c.day === dayAt(s)) }))
  const rows: SheetIn[] = raw.map(({ allowances, ...s }) => ({ ...s, finish_entered_later: finishedLater(allowances), from_phone: isFromPhone(allowances), extra: [...wrong({ ...s, allowances }), ...clockIssues(allowances, tz), ...ruleLines(allowances), ...(questionWords(allowances) ? [{ kind: 'query' as const, text: questionWords(allowances)! }] : [])] }))
  const published = team.shifts.filter(s => s.published)
  const now = (opts.now ?? new Date()).toISOString()
  // TEAM-3 — each person's own award minimum, and what was changed on a timesheet after the clock (edit history).
  const persons = await loadPayPersons(businessId, rows.map(r => r.staff_member_id).filter((x): x is string => !!x))
  const history = new Map(((sheetQ.data ?? []) as Array<{ id: string; allowances: unknown }>).map(r => [r.id, historyLines(r.allowances, tz)]))
  // TEAM-2 — the clock records as plain facts, for the questions worth asking (clock-checks.ts). No biometrics, no tracking.
  const punches: PunchFact[] = raw.flatMap(s => {
    if (!s.staff_member_id) return []
    const src = entriesOf(s.allowances).find(e => e.type === 'source') as { value?: string; device?: string } | undefined
    const wall = localWallClock(s.clock_in, tz), plan = shiftForClockIn(published, s.staff_member_id, wall)
    const base = { sheet_id: s.id, staff_member_id: s.staff_member_id, name: s.staff_name.split(' ')[0], source: (src?.value === 'phone' ? 'phone' : src?.value === 'kiosk' ? 'kiosk' : 'till') as PunchFact['source'], device: src?.device ?? null }
    return [{ ...base, action: 'in' as const, at: s.clock_in, wall, planned: plan ? plan.start_time.slice(11, 16) : null }, ...(s.clock_out ? [{ ...base, action: 'out' as const, at: s.clock_out, wall: localWallClock(s.clock_out, tz), planned: plan ? plan.end_time.slice(11, 16) : null }] : [])]
  })
  const seen = visits(rows), week = weekSoFar(all, tz, id => ({ employment_type: staff.get(id)?.employment_type ?? null, week_hours: persons[id]?.week_hours })), weekOf = new Map(raw.map(s => [s.id, week.get(s)]))
  const sheets = markSignals(markOverlaps(rows, rows.map(s => {
    const wall = localWallClock(s.clock_in, tz), who = s.staff_member_id ? staff.get(s.staff_member_id) : undefined
    return checkSheet(s, shiftForClockIn(published, s.staff_member_id, wall), team.publishedWeeks.has(mondayOf(wall.slice(0, 10))), who?.employment_type ?? null, pay, now, who?.pay_rate_cents ?? null, s.staff_member_id ? persons[s.staff_member_id] ?? null : null, seen.get(s), weekOf.get(s.id))
  })), buddySignals(punches)).map(k => (history.get(k.id)?.length ? { ...k, history: history.get(k.id) } : k))
    // TEAM-7 — the area the person works in (staff_members.department), for the exceptions table. null = not recorded.
    .map(k => ({ ...k, area: (k.staff_member_id ? staff.get(k.staff_member_id)?.department : null) ?? null }))
  // TEAM-7 — rostered and never clocked in: a published shift in these dates that has finished, that no timesheet of that
  // person belongs to (the same matching as "late": nearest start within 6 hours), on a day they were not on approved leave.
  const taken = new Set<unknown>()
  for (const s of rows) { const plan = shiftForClockIn(published, s.staff_member_id, localWallClock(s.clock_in, tz)); if (plan) taken.add(plan) }
  const nowWall = localWallClock(now, tz)
  const missed = published.filter(s => !taken.has(s) && s.staff_member_id && s.start_time.slice(0, 10) >= from && s.start_time.slice(0, 10) <= to && s.end_time.slice(0, 16) < nowWall && (!opts.staffId || s.staff_member_id === opts.staffId))
  const onLeave = missed.length ? (await loadAbsences(businessId, from, to)).leave.filter(l => l.status === 'approved' && !l.part) : []
  const absent: Absent[] = missed
    .filter(s => !onLeave.some(l => l.staff_id === s.staff_member_id && l.start_date <= s.start_time.slice(0, 10) && l.end_date >= s.start_time.slice(0, 10)))
    .map(s => ({ staff_member_id: s.staff_member_id, name: s.staff_name, area: staff.get(s.staff_member_id)?.department ?? null, date: s.start_time.slice(0, 10), planned: `${s.start_time.slice(11, 16)}–${s.end_time.slice(11, 16)}`, shift_id: s.id }))
  return { sheets, roster_published: team.publishedWeeks.has(mondayOf(from)), team, pay, absent }
}

/** Who changed a timesheet after the clock, and what, in words. Written by the edit route and the auto-approve job into pos_timesheets.allowances. */
export function historyLines(allowances: unknown, tz: string): string[] {
  const t = (iso: unknown) => (typeof iso === 'string' && iso ? localWallClock(iso, tz).slice(11, 16) : 'none')
  const day = (iso: unknown) => (typeof iso === 'string' ? localWallClock(iso, tz).slice(0, 10).split('-').reverse().join('/') : '')
  return entriesOf(allowances).flatMap(raw => {
    const e = raw as { type?: string; at?: string; by_name?: string; was?: Record<string, unknown>; now?: Record<string, unknown>; tolerance_min?: number; why?: string }
    if (e.type === 'auto_approved') return [`Approved by your rule on ${day(e.at)}: inside ${e.tolerance_min} minutes of the roster.`]
    if (e.type === 'went_home') return [`${e.by_name ?? 'The owner'} clocked them out at ${t(e.at)} on ${day(e.at)}: went home sick.`]
    if (e.type === 'added') return [`${e.by_name ?? 'The owner'} added this by hand on ${day(e.at)}.${typeof e.why === 'string' && e.why.trim() ? ` Why: ${e.why.trim()}` : ''}`]
    if (e.type !== 'edit') return []
    const parts: string[] = []
    // TEAM-7 — the same instant can be written two ways ("…Z" and "…+00:00"); only a time that reads differently is a change.
    // And a time that still reads as the same minute (a clock's 14:15:27 saved again as 14:15) is not one either.
    const minute = (v: unknown) => (typeof v === 'string' && v ? localWallClock(v, tz).slice(0, 16) : v ?? null)
    const moved = (a: unknown, b: unknown) => minute(a) !== minute(b)
    if (moved(e.was?.clock_in, e.now?.clock_in)) parts.push(`start ${t(e.was?.clock_in)} to ${t(e.now?.clock_in)}`)
    if (moved(e.was?.clock_out, e.now?.clock_out)) parts.push(`finish ${t(e.was?.clock_out)} to ${t(e.now?.clock_out)}`)
    if (e.was?.break_minutes !== e.now?.break_minutes) parts.push(`break ${Number(e.was?.break_minutes) || 0} to ${Number(e.now?.break_minutes) || 0} min`)
    // TEAM-7 — the reason typed with the change is kept beside it (older changes have none).
    const why = typeof e.why === 'string' && e.why.trim() ? ` Why: ${e.why.trim()}` : ''
    return parts.length ? [`${e.by_name ?? 'The owner'} changed ${parts.join(', ')} on ${day(e.at)}.${why}`] : []
  })
}
