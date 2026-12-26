/** M15 — the reads and the one write behind super on pay runs. Server only; the route has checked who is asking. Moves no money. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from './award-pay'
import { payFor } from './cover'
import { PAYDAY_SUPER } from './pay-extras'
import { paidOn } from './pay-paid'
import { filePeople } from './pay-run-load'
import { longerFor, superAside, superForRun, superKeys, superSent, withSuperSent, type AsideWork, type SuperAside, type SuperRun, type SuperRunIn } from './pay-super'
import { superRateFor } from './pay-tax'
import type { PayrollLineItem } from './payroll'
import { isLiveRun, timesheetIdsOf } from './payroll-once'
import { mondayOf, venueToday } from './schedule-week'
import { loadCheckedDays } from './timesheet-check-load'

interface RunRow { id: string; period_start: string; period_end: string; status: string; approved_at: string | null; notes: string | null; line_items: unknown }
/** How far back hours that are on no pay run are looked for. */
const BACK_DAYS = 27
const linesOf = (r: RunRow) => (Array.isArray(r.line_items) ? r.line_items : []) as PayrollLineItem[]

/** Every live run that can hold super under the rule that began on 1 July 2026. A run of June days paid in July is in it: the pay day decides. */
async function liveRuns(businessId: string): Promise<RunRow[]> {
  const { data, error } = await allRows<RunRow>(supabaseAdmin.from('payroll_runs').select('id,period_start,period_end,status,approved_at,notes,line_items').eq('business_id', businessId).gte('period_end', addDaysYmd(PAYDAY_SUPER.from, -62)).order('id'))
  if (error) throw new Error('payroll_runs read failed: ' + error.message)
  return (data ?? []).filter(r => isLiveRun(r.status))
}
const asIn = (r: RunRow, tz: string): SuperRunIn => ({ id: r.id, period_start: r.period_start.slice(0, 10), period_end: r.period_end.slice(0, 10), notes: r.notes, paid_on: r.status === 'approved' && r.approved_at ? localWallClock(r.approved_at, tz).slice(0, 10) : null, marked_paid_on: r.status === 'approved' ? paidOn(r.notes) : null })

async function superRunsOf(businessId: string, rows: RunRow[], tz: string, today: string): Promise<SuperRun[]> {
  const done = rows.filter(r => r.status === 'approved').map(r => ({ run: asIn(r, tz), lines: linesOf(r) }))
  const people = await filePeople(businessId, done.flatMap(d => d.lines.map(l => l.staff_member_id).filter((x): x is string => !!x)))
  const longer = longerFor(done, people)
  return done.map(d => superForRun(d.run, d.lines, people, today, longer)).filter((x): x is SuperRun => !!x && x.pay_day >= PAYDAY_SUPER.from && x.state !== 'nothing').sort((a, b) => b.pay_day.localeCompare(a.pay_day))
}
/** Super on every approved run since 1 July 2026, newest first. */
export async function loadSuperRuns(businessId: string, now = new Date()): Promise<{ today: string; runs: SuperRun[] }> {
  const tz = await resolveBusinessTimezone(businessId), today = venueToday(tz, now)
  return { today, runs: await superRunsOf(businessId, await liveRuns(businessId), tz, today) }
}
/** The later dates new employees have, for one run's pay slips and super file, so they say the same day as everywhere else. */
export async function longerDates(businessId: string): Promise<Record<string, string>> {
  const tz = await resolveBusinessTimezone(businessId), done = (await liveRuns(businessId)).filter(r => r.status === 'approved').map(r => ({ run: asIn(r, tz), lines: linesOf(r) }))
  return longerFor(done, await filePeople(businessId, done.flatMap(d => d.lines.map(l => l.staff_member_id).filter((x): x is string => !!x))))
}

export interface SuperBoard { today: string; week_to: string; runs: SuperRun[]; aside: SuperAside; worked_from: string }
/** What the payroll page shows: each run's super, and what to keep aside before the next pay. */
export async function loadSuperBoard(businessId: string, now = new Date()): Promise<SuperBoard> {
  const tz = await resolveBusinessTimezone(businessId), today = venueToday(tz, now), to = addDaysYmd(mondayOf(today), 6), from = addDaysYmd(today, -BACK_DAYS)
  const rows = await liveRuns(businessId)
  const [runs, days, staffQ] = await Promise.all([
    superRunsOf(businessId, rows, tz, today), loadCheckedDays(businessId, from, to, { now }),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,superannuation_rate').eq('business_id', businessId),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const rate = new Map(((staffQ.data ?? []) as Array<{ id: string; superannuation_rate: unknown }>).map(p => [p.id, p.superannuation_rate]))
  const held = new Set(rows.flatMap(r => timesheetIdsOf(r.line_items)))
  const worked: AsideWork[] = days.sheets.filter(s => !s.running && s.hours !== null && !held.has(s.id)).map(s => ({ staff_member_id: s.staff_member_id, name: s.name, cents: s.pay_cents }))
  // Shifts still to come, and the ones people are on now: a timesheet with no finish has no pay yet.
  const wall = localWallClock(now.toISOString(), tz).slice(0, 16), on = new Set(days.sheets.filter(s => s.running).map(s => s.staff_member_id))
  const ahead = days.team.shifts.filter(s => s.staff_member_id && !s.declined_at && s.end_time.slice(0, 16) > wall && (s.start_time.slice(0, 16) > wall || on.has(s.staff_member_id)))
  const byPerson = new Map<string, typeof ahead>(); for (const s of ahead) byPerson.set(s.staff_member_id!, [...(byPerson.get(s.staff_member_id!) ?? []), s])
  const rostered = (await Promise.all([...byPerson].map(async ([id, list]) => {
    const pay = await payFor(businessId, id, list.map(s => ({ id: s.id, start: s.start_time, end: s.end_time, break_minutes: s.break_minutes ?? 0, role: s.role })))
    return list.map((s): AsideWork => ({ staff_member_id: id, name: s.staff_name, cents: pay.get(s.id) ?? null }))
  }))).flat()
  const draft = rows.filter(r => r.status !== 'approved').reduce((t, r) => t + linesOf(r).reduce((s, l) => s + (l.super_cents || 0), 0), 0)
  return { today, week_to: to, worked_from: from, runs, aside: superAside(runs.reduce((t, r) => t + r.unsent_cents, 0), draft, worked, rostered, id => superRateFor(id ? rate.get(id) : null, today)) }
}

/** Mark people's super on a run as sent on a day, or take the mark off (`on` = null). `keys` = names as superForRun gives them; none = everybody still unsent. */
export async function markSuperSent(businessId: string, runId: string, on: string | null, keys: string[] | null, now = new Date()): Promise<{ error: string; status: number } | { people: string[] }> {
  const tz = await resolveBusinessTimezone(businessId), today = venueToday(tz, now)
  if (on !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on)))) return { error: 'Pick the day it was sent.', status: 400 }
  if (on !== null && on > today) return { error: 'That day has not come yet. Mark it once the money has gone.', status: 400 }
  const { data, error } = await supabaseAdmin.from('payroll_runs').select('id,status,period_start,notes,line_items,updated_at').eq('id', runId).eq('business_id', businessId).limit(1).maybeSingle()
  if (error) return { error: error.message, status: 500 }
  if (!data) return { error: 'That pay run was not found.', status: 404 }
  const run = data as unknown as RunRow & { updated_at: string | null }
  if (run.status !== 'approved') return { error: 'Approve the pay run first.', status: 409 }
  if (on !== null && on < run.period_start.slice(0, 10)) return { error: 'That is before the first day of this pay.', status: 400 }
  const lines = linesOf(run), all = superKeys(lines).filter((_, i) => lines[i].super_cents > 0)
  const mine = keys?.length ? [...new Set(keys)] : all.filter(k => on === null || !superSent(run.notes).has(k))
  if (mine.some(k => !all.includes(k))) return { error: 'Someone on that list has no super on this pay run. Reload and try again.', status: 400 }
  if (!mine.length) return { error: 'Nobody’s super on this pay run is waiting to be marked.', status: 409 }
  let q = supabaseAdmin.from('payroll_runs').update({ notes: withSuperSent(run.notes, mine, on), updated_at: now.toISOString() }).eq('id', runId).eq('business_id', businessId).eq('status', 'approved')
  // Two people marking at once: the second is told to look again, and nobody's mark is written over.
  q = run.updated_at ? q.eq('updated_at', run.updated_at) : q.is('updated_at', null)
  const { data: done, error: e } = await q.select('id')
  return e ? { error: e.message, status: 500 } : (done ?? []).length ? { people: mine } : { error: 'That pay run has just changed. Reload and try again.', status: 409 }
}
