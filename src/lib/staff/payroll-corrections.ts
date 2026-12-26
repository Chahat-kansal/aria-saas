/**
 * TEAM-7 job 9 (bar 26) — a fix to someone's hours after their pay period was closed, or after the hours were paid. Server only.
 *
 * The closed timesheet is never touched. A correction keeps the old times and the new ones, the reason, who and when; its worth
 * is the award engine's price of that person's WEEK with the change, less the price without it (the whole week, because the
 * award's shortest shift is worked out over the day, and more hours on Monday can make overtime on Saturday). It goes in the next pay run made, once, and is marked
 * with that run when the run is approved.
 *   Amounts, reason, period, paid_in_run_id: pay_corrections. The times: timesheet_edits rows named correction_*, written at the
 *   same moment (created_at = edited_at), because pay_corrections has no columns for times.
 * A correction that makes a day worth LESS is kept and shown, and is not taken off anyone's pay: an overpayment comes off only
 * with the person's written agreement (see pay-extras.ts), so the pay run says so and leaves it for the owner.
 */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { localWallClock } from './award-pay'
import { visits } from './engagements'
import { weekSoFar } from './week-hours'
import { isLiveRun } from './payroll-once'
import { correctionIdsOf } from './payroll-claim'
import { closedOver } from './payroll-periods'
import { loadAwardContext, loadPayPersons } from './roster'
import { shiftInstant } from './roster-shape'
import { mondayOf, venueDayWindow } from './schedule-week'
import { claimsCorrected, unconfirmWeek } from './hours-claims'
import { payFor, type PayContext } from './timesheet-check'
import { computeHours } from './timesheets'
import { groupEdits, readEdits, writeEdits, type EditRow } from './timesheet-edits'

interface Times { clock_in: string | null; clock_out: string | null; break_minutes: number }
interface Row { id: string; staff_member_id: string | null; clock_in: string; clock_out: string | null; break_minutes: number | null; break_type: string | null; hours_worked: number | null; pay_rate_cents: number | null }
export interface Correction {
  id: string; staff_member_id: string | null; staff_name: string | null; timesheet_id: string | null; day: string
  was: Times; now: Times; diff_cents: number; reason: string; created_at: string; paid_in_run_id: string | null
}
interface Stored { id: string; staff_member_id: string | null; staff_name: string | null; timesheet_id: string | null; old_cents: number; new_cents: number; reason: string; created_at: string; paid_in_run_id: string | null }
const F = { clock_in: 'correction_clock_in', clock_out: 'correction_clock_out', break_minutes: 'correction_break_minutes' } as const

const timesOf = (g: EditRow[], side: 'old_value' | 'new_value'): Times => {
  const v = (f: string) => g.find(r => r.field === f)?.[side] ?? null
  return { clock_in: v(F.clock_in), clock_out: v(F.clock_out), break_minutes: Number(v(F.break_minutes)) || 0 }
}
/** Every correction of a business, or of one person, oldest first. */
export async function loadCorrections(businessId: string, timezone: string, opts: { staffId?: string; unpaidOnly?: boolean } = {}): Promise<Correction[]> {
  let q = supabaseAdmin.from('pay_corrections').select('id,staff_member_id,staff_name,timesheet_id,old_cents,new_cents,reason,created_at,paid_in_run_id').eq('business_id', businessId)
  if (opts.staffId) q = q.eq('staff_member_id', opts.staffId)
  if (opts.unpaidOnly) q = q.is('paid_in_run_id', null)
  const { data, error } = await allRows<Stored>(q.order('created_at').order('id'))
  if (error) throw new Error('pay_corrections read failed: ' + error.message)
  const rows = (data ?? []) as Stored[]
  if (!rows.length) return []
  const groups = groupEdits((await readEdits(businessId, opts.staffId)).filter(e => e.field.startsWith('correction_')))
  return rows.map(c => {
    const g = groups.find(x => x[0].staff_member_id === c.staff_member_id && Date.parse(x[0].edited_at) === Date.parse(c.created_at)) ?? []
    const was = timesOf(g, 'old_value'), now = timesOf(g, 'new_value'), at = now.clock_in ?? was.clock_in
    return { id: String(c.id), staff_member_id: c.staff_member_id, staff_name: c.staff_name, timesheet_id: c.timesheet_id, day: localWallClock(at ?? c.created_at, timezone).slice(0, 10), was, now, diff_cents: Number(c.new_cents) - Number(c.old_cents), reason: c.reason, created_at: c.created_at, paid_in_run_id: c.paid_in_run_id }
  })
}

const hm = (iso: string | null, tz: string) => (iso ? localWallClock(iso, tz).slice(11, 16) : 'none')
const dayWords = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** "start 09:00 to 08:30, finish 14:00 to 17:00", only what moved. */
export function movedWords(c: Pick<Correction, 'was' | 'now'>, tz: string): string {
  if (!c.was.clock_in) return `hours added, ${hm(c.now.clock_in, tz)} to ${hm(c.now.clock_out, tz)}`
  const parts = [hm(c.was.clock_in, tz) !== hm(c.now.clock_in, tz) ? `start ${hm(c.was.clock_in, tz)} to ${hm(c.now.clock_in, tz)}` : '', hm(c.was.clock_out, tz) !== hm(c.now.clock_out, tz) ? `finish ${hm(c.was.clock_out, tz)} to ${hm(c.now.clock_out, tz)}` : '', c.was.break_minutes !== c.now.break_minutes ? `break ${c.was.break_minutes} to ${c.now.break_minutes} min` : '']
  return parts.filter(Boolean).join(', ')
}
/** The words on a pay line and a pay slip. */
export const correctionLabel = (c: Correction, tz: string) => `Correction for ${dayWords(c.day)} (${movedWords(c, tz)}): ${c.reason}`

/** Corrections already on another pay run that is not cancelled, whatever its dates. */
export async function correctionsHeld(businessId: string, ids: string[], exceptRunId: string | null = null): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const { data, error } = await allRows<{ id: string; status: string; line_items: unknown }>(supabaseAdmin.from('payroll_runs').select('id,status,line_items').eq('business_id', businessId).order('id'))
  if (error) throw new Error('payroll_runs read failed: ' + error.message)
  const held = new Set((data ?? []).filter(r => isLiveRun(r.status) && String(r.id) !== String(exceptRunId)).flatMap(r => correctionIdsOf(r.line_items)))
  return new Set(ids.filter(id => held.has(id)))
}
/** What the next pay run owes: unpaid corrections for days up to the run's last day, that no other live run holds. By person. */
export async function correctionsToPay(businessId: string, periodEnd: string, timezone: string): Promise<Map<string, Array<{ id: string; label: string; cents: number }>>> {
  const all = (await loadCorrections(businessId, timezone, { unpaidOnly: true })).filter(c => c.staff_member_id && c.day <= periodEnd), held = await correctionsHeld(businessId, all.map(c => c.id))
  const out = new Map<string, Array<{ id: string; label: string; cents: number }>>()
  for (const c of all) if (!held.has(c.id)) out.set(c.staff_member_id!, [...(out.get(c.staff_member_id!) ?? []), { id: c.id, label: correctionLabel(c, timezone), cents: c.diff_cents }])
  return out
}

export type CorrectionResult = { correction: { id: string; day: string; old_cents: number; new_cents: number } } | { refused: string; status: number }
const no = (refused: string, status = 400): CorrectionResult => ({ refused, status })
const HM = /^([01]\d|2[0-3]):[0-5]\d$/

/** `in` and `out` are venue times HH:MM; a finish at or before the start is after midnight. `by` is the owner (the route checks). */
export async function makeCorrection(businessId: string, c: { staffId: string; day: string; sheetId?: string | null; in?: string | null; out?: string | null; breakMinutes?: number | null; reason: string; by: string; now?: Date }): Promise<CorrectionResult> {
  const reason = c.reason.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (!reason) return no('Not saved: say why. A correction to a closed week always keeps its reason.')
  if ((c.in && !HM.test(c.in)) || (c.out && !HM.test(c.out))) return no('Those times could not be read.')
  const ctx = await loadAwardContext(businessId), tz = ctx.timezone as string, pay: PayContext = { awards: ctx.awards, state: ctx.state, timezone: tz }
  const { data: who, error: whoErr } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,employment_type,pay_rate_cents').eq('id', c.staffId).eq('business_id', businessId).limit(1).maybeSingle()
  if (whoErr) return no(whoErr.message, 500)
  if (!who) return no('That person is not on your team.', 404)
  const person = who as { id: string; first_name: string; last_name: string; employment_type: string | null; pay_rate_cents: number | null }

  const from = mondayOf(c.day), w = venueDayWindow(from, addDaysYmd(from, 6), tz), dayOf = (r: { clock_in: string }) => localWallClock(r.clock_in, tz).slice(0, 10)
  const { data: found, error: readErr } = await allRows(supabaseAdmin.from('pos_timesheets').select('id,staff_member_id,clock_in,clock_out,break_minutes,break_type,hours_worked,pay_rate_cents,payroll_run_id').eq('business_id', businessId).eq('staff_member_id', c.staffId).gte('clock_in', w.from).lte('clock_in', w.to).order('clock_in').order('id'))
  if (readErr) return no(readErr.message, 500)
  const stored = (found ?? []) as Array<Row & { payroll_run_id: string | null }>, period = await closedOver(businessId, c.day)
  if (!period && !stored.some(s => s.payroll_run_id && dayOf(s) === c.day)) return no('This week is not closed yet and these hours have not been paid, so fix the timesheet itself.', 409)

  // The week as it stands: the closed timesheets with every earlier correction laid over them.
  const rows: Row[] = stored.map(({ payroll_run_id: _p, ...s }) => ({ ...s }))
  const over = (r: Row, t: Times): Row => ({ ...r, clock_in: t.clock_in ?? r.clock_in, clock_out: t.clock_out, break_minutes: t.break_minutes, hours_worked: t.clock_in && t.clock_out ? computeHours(t.clock_in, t.clock_out, r.break_type === 'paid' ? 0 : t.break_minutes) : null })
  const blank = (id: string): Row => ({ id, staff_member_id: c.staffId, clock_in: '', clock_out: null, break_minutes: 0, break_type: 'unpaid', hours_worked: null, pay_rate_cents: person.pay_rate_cents })
  for (const p of (await loadCorrections(businessId, tz, { staffId: c.staffId })).filter(x => x.day >= from && x.day <= addDaysYmd(from, 6))) {
    const id = p.timesheet_id ?? 'added ' + p.day, i = rows.findIndex(r => r.id === id)
    if (i >= 0) rows[i] = over(rows[i], p.now); else rows.push(over(blank(id), p.now))
  }
  const today = rows.filter(r => dayOf(r) === c.day || r.id === c.sheetId), target = c.sheetId ? today.find(r => r.id === c.sheetId) : today.length === 1 ? today[0] : undefined
  if (c.sheetId && !target) return no('That timesheet was not found on that day.', 404)
  if (!target && today.length > 1) return no('There is more than one entry that day: say which one.')
  const was: Times = { clock_in: target?.clock_in ?? null, clock_out: target?.clock_out ?? null, break_minutes: Number(target?.break_minutes) || 0 }
  const startAt = c.in || (was.clock_in ? localWallClock(was.clock_in, tz).slice(11, 16) : ''), to = c.out || (was.clock_out ? localWallClock(was.clock_out, tz).slice(11, 16) : '')
  if (!startAt || !to) return no('Give both a start and a finish.')
  // A time that was not changed keeps its stored instant, seconds and all: only what the owner moved is priced as moved.
  const same = (iso: string | null, t: string) => !!iso && localWallClock(iso, tz).slice(11, 16) === t
  const now: Times = {
    clock_in: same(was.clock_in, startAt) ? was.clock_in : shiftInstant(`${c.day}T${startAt}:00`, tz).toISOString(),
    clock_out: same(was.clock_out, to) ? was.clock_out : shiftInstant(`${to <= startAt ? addDaysYmd(c.day, 1) : c.day}T${to}:00`, tz).toISOString(),
    break_minutes: c.breakMinutes == null ? was.break_minutes : Math.max(0, Math.round(c.breakMinutes)),
  }
  if (now.clock_in === was.clock_in && now.clock_out === was.clock_out && now.break_minutes === was.break_minutes) return no('Nothing was changed, so there is nothing to correct.')
  if (Date.parse(now.clock_out!) <= Date.parse(now.clock_in!)) return no('The finish has to be after the start.')
  const newHours = computeHours(now.clock_in!, now.clock_out!, target?.break_type === 'paid' ? 0 : now.break_minutes)
  if (!(newHours > 0)) return no('That leaves no hours worked. Check the times and the break.')

  const persons = await loadPayPersons(businessId, [c.staffId])
  const price = (list: Row[]): { week: number; day: number } | null => {
    const seen = visits(list), week = weekSoFar(list, tz, () => ({ employment_type: person.employment_type, week_hours: persons[c.staffId]?.week_hours }))
    const parts = list.filter(r => r.clock_out).map(r => ({ day: r === target || dayOf(r) === c.day, cents: payFor(r, person.employment_type, pay, person.pay_rate_cents, persons[c.staffId] ?? null, seen.get(r), week.get(r)).cents }))
    return parts.some(p => p.cents == null) ? null : { week: parts.reduce((t, p) => t + (p.cents ?? 0), 0), day: parts.reduce((t, p) => t + (p.day ? p.cents ?? 0 : 0), 0) }
  }
  const after = target ? rows.map(r => (r === target ? over(r, now) : r)) : [...rows, over(blank('added ' + c.day), now)]
  // Kept as the day's pay before, and that plus what the whole week changes by: overtime it makes later in the week is in it.
  const before = price(rows), changed = price(after), oldCents = before?.day ?? null, newCents = before && changed ? before.day + changed.week - before.week : null
  if (oldCents == null || newCents == null) return no('No pay rate is on file for this person, so the difference in pay cannot be worked out. Add their rate first.', 409)

  const at = (c.now ?? new Date()).toISOString(), sheetId = target && !target.id.startsWith('added ') ? target.id : null
  const editErr = await writeEdits(businessId, { sheetId, staffId: c.staffId, by: c.by, byName: 'The owner', at, reason, changes: (Object.keys(F) as Array<keyof typeof F>).map(k => ({ field: F[k], old: was.clock_in ? was[k] : null, new: now[k] })) })
  if (editErr) return no('The correction was not saved: ' + editErr, 500)
  const { data, error } = await supabaseAdmin.from('pay_corrections').insert({ business_id: businessId, staff_member_id: c.staffId, staff_name: `${person.first_name} ${person.last_name}`.trim(), pay_period_id: period?.id ?? null, timesheet_id: sheetId, old_cents: oldCents, new_cents: newCents, reason, created_by: c.by, created_at: at }).select('id').single()
  if (error || !data) return no('The correction was not saved: ' + (error?.message ?? 'no answer'), 500)
  { const e = await unconfirmWeek(businessId, c.staffId, c.day, tz) ?? await claimsCorrected(businessId, c.staffId, c.day, reason, c.by, tz, c.now); if (e) console.error('[corrections] the confirmation or what they said was not updated:', e) }   // TEAM-8 — they confirmed other hours
  return { correction: { id: String((data as { id: string }).id), day: c.day, old_cents: oldCents, new_cents: newCents } }
}

/** For the timecard: a person's corrections for a week, with which pay each goes into, in words. */
export async function correctionsForCard(businessId: string, staffId: string, week: string, timezone: string): Promise<Array<{ id: string; day: string; old: string; now: string; text: string; pay_cents: number }>> {
  const from = mondayOf(week), to = addDaysYmd(from, 6), mine = (await loadCorrections(businessId, timezone, { staffId })).filter(c => c.day >= from && c.day <= to)
  if (!mine.length) return []
  const paidIn = [...new Set(mine.map(c => c.paid_in_run_id).filter((x): x is string => !!x))], held = await correctionsHeld(businessId, mine.filter(c => !c.paid_in_run_id).map(c => c.id))
  const { data, error } = paidIn.length ? await supabaseAdmin.from('payroll_runs').select('id,period_start,period_end').eq('business_id', businessId).in('id', paidIn) : { data: [], error: null }
  if (error) throw new Error('payroll_runs read failed: ' + error.message)
  const runs = new Map(((data ?? []) as Array<{ id: string; period_start: string; period_end: string }>).map(r => [r.id, r]))
  return mine.map(c => {
    const run = c.paid_in_run_id ? runs.get(c.paid_in_run_id) : null, movedOut = hm(c.was.clock_out, timezone) !== hm(c.now.clock_out, timezone)
    const where = run ? `Paid in the pay run for ${dayWords(run.period_start.slice(0, 10))} to ${dayWords(run.period_end.slice(0, 10))}.` : c.diff_cents < 0 ? 'This makes the pay less. It is not taken off by itself: agree it with them in writing first.' : held.has(c.id) ? 'On a pay run that is not approved yet.' : 'Goes into the next pay run.'
    return { id: c.id, day: c.day, old: movedOut ? hm(c.was.clock_out, timezone) : hm(c.was.clock_in, timezone), now: movedOut ? hm(c.now.clock_out, timezone) : hm(c.now.clock_in, timezone), text: `The owner corrected this after it was closed: ${movedWords(c, timezone)}. Why: ${c.reason}. ${where}`, pay_cents: c.diff_cents }
  })
}
