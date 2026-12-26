/**
 * TEAM-8 (bar 16) — "Something is wrong" from a staff member's phone: which day, the right times, and why.
 *
 * It is kept on the timesheet it is about (an entry of type 'wrong' in `allowances`, beside the manager's own questions), so the claim, the
 * hours and what was done about them are one record. A day with no timesheet at all is kept on another timesheet of the same week, with its own
 * day on it. It never changes an hour: it holds the timesheet back and puts it in front of the manager (timesheet-check-load.ts).
 *
 * It stops waiting when a person does something after it: the times are changed, the manager keeps them with a reason, the timesheet is
 * approved, the missing day is added, or the person says after all that the hours are right.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from './award-pay'
import { mondayOf, venueDayWindow, venueToday } from './schedule-week'

type Entry = Record<string, unknown>
const list = (raw: unknown): Entry[] => (Array.isArray(raw) ? raw.filter((e): e is Entry => !!e && typeof e === 'object') : [])
const after = (a: unknown, b: string) => typeof a === 'string' && Date.parse(a) > Date.parse(b)
const clean = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const HM = /^([01]\d|2[0-3]):[0-5]\d$/, YMD = /^\d{4}-\d{2}-\d{2}$/
export const dayName = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export interface Says { in?: string; out?: string; break_min?: number }
export interface Claim { at: string; day: string; says: Says; why: string; /** waiting = the manager has not dealt with it. */ state: 'waiting' | 'changed' | 'kept' | 'approved' | 'withdrawn' | 'replaced'; /** What the manager wrote when they kept the hours. */ answer: string | null; by_name: string | null }
export interface ClaimRow { allowances: unknown; approved?: boolean | null; approved_at?: string | null; staff_confirmed_at?: string | null }

/** Every claim on a timesheet, oldest first, and what became of it. */
export function claimsOn(row: ClaimRow): Claim[] {
  const all = list(row.allowances), mine = all.filter(e => e.type === 'wrong' && typeof e.at === 'string' && typeof e.day === 'string')
  return mine.map(e => {
    const at = String(e.at), day = String(e.day), no = all.find(x => x.type === 'wrong_answer' && String(x.about ?? '') === at)
    const state: Claim['state'] = no ? (no.done === 'changed' ? 'changed' : 'kept') : mine.some(x => x !== e && x.day === day && after(x.at, at)) ? 'replaced' : all.some(x => x.type === 'edit' && after(x.at, at)) ? 'changed'
      : row.approved && after(row.approved_at, at) ? 'approved' : after(row.staff_confirmed_at, at) ? 'withdrawn' : 'waiting'
    return { at, day, says: (e.says && typeof e.says === 'object' ? e.says : {}) as Says, why: String(e.why ?? ''), state, answer: no ? String(no.text ?? '') : null, by_name: no?.by_name ? String(no.by_name) : null }
  })
}
const rightTimes = (s: Says) => [s.in ? `start ${s.in}` : '', s.out ? `finish ${s.out}` : '', s.break_min != null ? `break ${s.break_min} min` : ''].filter(Boolean).join(', ')
/** The line the manager reads. `own` = it is about the timesheet it sits on. */
export function claimWords(c: Claim, own: boolean): string {
  const t = rightTimes(c.says)
  return `${own ? `They say this is wrong${t ? `. It should be: ${t}` : ''}.` : `They say ${dayName(c.day)} is missing${t ? `: ${t}` : ''}.`} Why: “${c.why}”`
}

export interface Me { business_id: string; staff_member_id: string }
export interface ClaimAsk { day?: unknown; sheet_id?: unknown; start?: unknown; finish?: unknown; break_minutes?: unknown; why?: unknown }
type Answer = { ok: true; day: string } | { ok: false; error: string; status: number }
const no = (error: string, status = 409): Answer => ({ ok: false, error, status })
interface Row extends ClaimRow { id: string; clock_in: string; clock_out: string | null; break_minutes: number | null; updated_at: string | null }
export const NO_RECORD = 'There is no record of any work that week, so there is nothing to put this on. Send your manager a message with the day and the times.'

export async function sayWrong(me: Me, raw: ClaimAsk, now = new Date()): Promise<Answer> {
  const day = String(raw.day ?? ''), start = String(raw.start ?? ''), finish = String(raw.finish ?? ''), why = clean(raw.why, 300), br = raw.break_minutes == null || raw.break_minutes === '' ? null : Number(raw.break_minutes)
  if (!YMD.test(day) || Number.isNaN(Date.parse(day))) return no('Pick the day that is wrong.', 400)
  if ((start && !HM.test(start)) || (finish && !HM.test(finish))) return no('Those times could not be read.', 400)
  if (br != null && !(Number.isInteger(br) && br >= 0 && br <= 480)) return no('The break is in minutes, from 0 to 480.', 400)
  if (why.length < 3) return no('Say in a few words what is wrong.', 400)
  const tz = await resolveBusinessTimezone(me.business_id), today = venueToday(tz, now)
  if (day > today) return no('That day has not happened yet.', 400)
  if (day < addDaysYmd(today, -84)) return no('That is more than 12 weeks ago. Talk to your manager about it.', 400)
  // Twice at most: the clock or the manager may write to the same timesheet between our read and our save.
  for (let i = 0; i < 2; i++) {
    const from = mondayOf(day), w = venueDayWindow(from, addDaysYmd(from, 6), tz)
    const { data, error } = await allRows<Row>(supabaseAdmin.from('pos_timesheets').select('id,clock_in,clock_out,break_minutes,allowances,updated_at').eq('business_id', me.business_id).eq('staff_member_id', me.staff_member_id).gte('clock_in', w.from).lte('clock_in', w.to).order('clock_in').order('id'))
    if (error) return no('That was not sent. Please try again.', 500)
    const rows = (data ?? []) as Row[], dayOf = (r: Row) => localWallClock(r.clock_in, tz).slice(0, 10), on = rows.filter(r => dayOf(r) === day)
    if (raw.sheet_id && !on.some(r => r.id === raw.sheet_id)) return no('That entry was not found. Refresh to see your hours.', 404)
    const own = raw.sheet_id ? on.find(r => r.id === raw.sheet_id)! : on.length === 1 ? on[0] : null
    if (!own && on.length > 1) return no('You clocked in more than once that day. Pick which one is wrong.', 400)
    if (!own && (!start || !finish)) return no('Give the time you started and the time you finished.', 400)
    if (!rows.length) return no(NO_RECORD)
    const was = own ? { in: localWallClock(own.clock_in, tz).slice(11, 16), out: own.clock_out ? localWallClock(own.clock_out, tz).slice(11, 16) : null, br: Number(own.break_minutes) || 0 } : null
    const says: Says = { ...(start && start !== was?.in ? { in: start } : {}), ...(finish && finish !== was?.out ? { out: finish } : {}), ...(br != null && br !== was?.br ? { break_min: br } : {}) }
    const host = own ?? rows[0], at = now.toISOString()
    let q = supabaseAdmin.from('pos_timesheets').update({ allowances: [...list(host.allowances), { type: 'wrong', at, day, says, why }], staff_confirmed_at: null, updated_at: at }).eq('id', host.id).eq('business_id', me.business_id).eq('staff_member_id', me.staff_member_id)
    q = host.updated_at == null ? q.is('updated_at', null) : q.eq('updated_at', host.updated_at)
    const { data: saved, error: e } = await q.select('id')
    if (e) return no('That was not sent. Please try again.', 500)
    if (!(saved ?? []).length) continue
    const err = await unconfirmWeek(me.business_id, me.staff_member_id, day, tz)
    if (err) console.error('[hours-claims] the week kept its confirmation:', err)
    return { ok: true, day }
  }
  return no('Your hours changed while this was being sent. Look at them again.')
}

/** The person confirmed a week as it was. Anything changed in it, by anyone, takes that off every timesheet of the week. */
export async function unconfirmWeek(businessId: string, staffId: string, day: string, tz: string): Promise<string | null> {
  const from = mondayOf(day), w = venueDayWindow(from, addDaysYmd(from, 6), tz)
  const { error } = await supabaseAdmin.from('pos_timesheets').update({ staff_confirmed_at: null }).eq('business_id', businessId).eq('staff_member_id', staffId).gte('clock_in', w.from).lte('clock_in', w.to).not('staff_confirmed_at', 'is', null)
  return error?.message ?? null
}

/** The manager looked and keeps the hours as they are. The reason goes to the person. The route has checked who is asking. */
export async function keepHours(businessId: string, sheetId: string, by: { id: string; name: string | null }, reason: string, now = new Date()): Promise<string | null> {
  const text = clean(reason, 300)
  if (text.length < 3) return 'Say why the hours stay as they are. They see your words.'
  const { data, error } = await supabaseAdmin.from('pos_timesheets').select('id,allowances,approved,approved_at,staff_confirmed_at,updated_at').eq('id', sheetId).eq('business_id', businessId).maybeSingle()
  if (error) return error.message
  if (!data) return 'That timesheet was not found.'
  const row = data as ClaimRow & { updated_at: string | null }, open = claimsOn(row).filter(c => c.state === 'waiting')
  if (!open.length) return 'There is nothing waiting for an answer on that timesheet.'
  return settle(businessId, sheetId, row, open, { text, by: by.id, ...(by.name ? { by_name: by.name } : {}) }, now)
}
/** A correction was made to a closed day (payroll-corrections.ts): what the person said about that day is dealt with. */
export async function claimsCorrected(businessId: string, staffId: string, day: string, text: string, by: string, tz: string, now = new Date()): Promise<string | null> {
  const from = mondayOf(day), w = venueDayWindow(from, addDaysYmd(from, 6), tz)
  const { data, error } = await allRows<ClaimRow & { id: string; updated_at: string | null }>(supabaseAdmin.from('pos_timesheets').select('id,allowances,approved,approved_at,staff_confirmed_at,updated_at').eq('business_id', businessId).eq('staff_member_id', staffId).gte('clock_in', w.from).lte('clock_in', w.to).order('id'))
  if (error) return error.message
  for (const row of (data ?? []) as Array<ClaimRow & { id: string; updated_at: string | null }>) {
    const open = claimsOn(row).filter(c => c.state === 'waiting' && c.day === day)
    if (open.length) { const e = await settle(businessId, row.id, row, open, { text, by, done: 'changed' }, now); if (e) return e }
  }
  return null
}
async function settle(businessId: string, sheetId: string, row: ClaimRow & { updated_at: string | null }, open: Claim[], answer: Entry, now: Date): Promise<string | null> {
  const at = now.toISOString()
  let q = supabaseAdmin.from('pos_timesheets').update({ allowances: [...list(row.allowances), ...open.map(c => ({ type: 'wrong_answer', at, about: c.at, day: c.day, ...answer }))], updated_at: at }).eq('id', sheetId).eq('business_id', businessId)
  q = row.updated_at == null ? q.is('updated_at', null) : q.eq('updated_at', row.updated_at)
  const { data: saved, error: e } = await q.select('id')
  return e ? e.message : (saved ?? []).length ? null : 'That timesheet changed while this was being saved. Please try again.'
}
