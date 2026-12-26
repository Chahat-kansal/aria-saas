/**
 * TEAM-8 — a staff member asking for leave, seeing what it would use first, and taking it back. Server only: every caller has worked out who
 * the person is from their own login and passes only that. The count is leave-count.ts, the same one the manager's side uses.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { dayHoursOf, NES_LEAVE } from './leave-accrual'
import { loadLeaveBalances } from './leave-balance'
import { daysWords, usualWeekHours, type LeaveBasis, type LeaveCount } from './leave-count'
import { loadLeaveCounter, type LeaveCounter } from './leave-count-load'
import { readLeaveNotes, typedNote, withCancelAsk } from './leave-notes'
import { goodWindow, offDuring, partNote, partOf, type Window } from './time-off'

export const LEAVE_ASK_TYPES = ['annual', 'sick', 'personal', 'compassionate', 'unpaid', 'long_service', 'parental', 'other'] as const
const KIND: Record<string, string> = { annual: 'annual leave', sick: 'sick and carer’s leave', personal: 'sick and carer’s leave', compassionate: 'compassionate leave', unpaid: 'unpaid leave', long_service: 'long service leave', parental: 'parental leave', other: 'leave' }
const pool = (t: string) => (t === 'personal' ? 'sick' : t), YMD = /^\d{4}-\d{2}-\d{2}$/, real = (d: string) => YMD.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d
const au = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '')
export const spanOf = (l: { start_date: string; end_date: string; part?: Window | null }) => (l.start_date === l.end_date ? au(l.start_date) + (l.part ? `, ${l.part.from} to ${l.part.to}` : '') : `${au(l.start_date)} to ${au(l.end_date)}`)
type No = { ok: false; error: string; status: number }
const no = (error: string, status = 400): No => ({ ok: false, error, status })

export interface Me { business_id: string; staff_member_id: string }
export interface LeaveAsk { type: string; from: string; to: string; part: Window | null; note?: string | null }
export interface LeavePreview {
  hours: number | null; days: number; bases: LeaveBasis[]; words: string[]; holidays: string[]
  /** null = this kind of leave has no balance, or none has been set. */
  balance: { today: number; /** On the first day of the leave, with what builds up until then and everything approved or waiting counted. */ then: number; after: number; waiting: number; /** false = Aria cannot tell what will build up, so it is left out. */ builds_up: boolean } | null
  /** Said when there is no balance to show. */
  no_balance: string | null
  shifts: Array<{ start: string; end: string }>
  enough: boolean
}
interface Row { id: string; leave_type: string; start_date: string; end_date: string; days_taken: number | string | null; status: string; notes: string | null; created_at: string | null }

/** What was asked, checked. Types the database keeps, real dates, a first day before the last, and leave already gone only where that is normal. */
export function checkAsk(raw: { leave_type?: unknown; start_date?: unknown; end_date?: unknown; part_from?: unknown; part_to?: unknown; notes?: unknown }, today: string): { ask: LeaveAsk } | { error: string } {
  const type = String(raw.leave_type ?? 'annual'), from = String(raw.start_date ?? '').slice(0, 10), to = String(raw.end_date ?? '').slice(0, 10)
  if (!(LEAVE_ASK_TYPES as readonly string[]).includes(type)) return { error: 'Pick the kind of leave from the list.' }
  if (!real(from) || !real(to)) return { error: 'Pick the first and the last day.' }
  if (to < from) return { error: 'The last day has to be on or after the first day.' }
  if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) return { error: 'That is more than a year. Talk to your manager about leave that long.' }
  if (from > addDaysYmd(today, 730)) return { error: 'That is more than two years away.' }
  if (['sick', 'personal', 'compassionate'].includes(type) ? from < addDaysYmd(today, -31) : from < today) return { error: 'Those days have already gone. Ask your manager to put them in.' }
  const part = raw.part_from || raw.part_to ? { from: String(raw.part_from ?? ''), to: String(raw.part_to ?? '') } : null
  if (part && (!goodWindow(part) || from !== to)) return { error: 'Part of a day needs one day, and a finish after the start.' }
  return { ask: { type, from, to, part, note: typedNote(raw.notes as string | null) } }
}

async function mine(me: Me): Promise<Row[]> {
  const { data, error } = await supabaseAdmin.from('staff_leave').select('id,leave_type,start_date,end_date,days_taken,status,notes,created_at').eq('business_id', me.business_id).eq('staff_id', me.staff_member_id).in('status', ['pending', 'approved'])
  if (error) throw new Error('staff_leave read failed: ' + error.message)
  return ((data ?? []) as Row[]).filter(l => l.leave_type !== 'accrual' && l.notes !== 'auto-accrual')
}
const over = (l: Row, a: LeaveAsk) => offDuring({ start_date: l.start_date, end_date: l.end_date, part: partOf(l) }, `${a.from}T${a.part?.from ?? '00:00'}`, `${a.to}T${a.part?.to ?? '23:59'}`)
const overWords = (l: Row) => `You ${l.status === 'approved' ? 'already have leave' : 'have already asked for leave'} then: ${spanOf({ ...l, part: partOf(l) })}. ${l.status === 'approved' ? 'Ask to cancel that first, or pick other days.' : 'Cancel that one first, or pick other days.'}`

async function look(me: Me, a: LeaveAsk, today: string, counter: LeaveCounter, rows: Row[], now: Date): Promise<{ count: LeaveCount; preview: LeavePreview } | No> {
  const count = counter.count(me.staff_member_id, a.from, a.to, a.part), facts = counter.facts(me.staff_member_id)
  if (!count || !facts) return no('You are not on this team any more.', 404)
  const balances = await loadLeaveBalances(me.business_id, me.staff_member_id, now), kept = a.type === 'annual' || pool(a.type) === 'sick', b = kept ? balances.find(x => pool(x.leave_type) === pool(a.type)) : undefined
  let balance: LeavePreview['balance'] = null, no_balance: string | null = null
  if (b) {
    // What today's balance does not have yet: what is still waiting, and what builds up before the leave starts.
    const waiting = rows.filter(l => l.status === 'pending' && pool(l.leave_type) === pool(a.type)).reduce((t, l) => t + (Number(l.days_taken) || 0), 0)
    const ahead = Math.max(0, (Date.parse(a.from + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86_400_000 - 1), week = usualWeekHours(facts), dh = dayHoursOf(facts.person)
    const grows = b.built_up_days != null && week != null && !!dh, rate = pool(a.type) === 'sick' ? NES_LEAVE.personal_per_ordinary_hour : NES_LEAVE.annual_per_ordinary_hour
    const then = +(b.remaining_days - waiting + (grows ? week! * ahead / 7 * rate / dh! : 0)).toFixed(2)
    balance = { today: b.remaining_days, then, after: +(then - count.days).toFixed(2), waiting: +waiting.toFixed(2), builds_up: grows || ahead === 0 }
  } else no_balance = !kept ? `${KIND[a.type][0].toUpperCase()}${KIND[a.type].slice(1)} does not come off your annual or sick leave.` : facts.person.employment_type === 'casual' ? 'Casual staff do not build up paid leave, so this is not paid. It tells your manager you want the time off.' : `Your ${KIND[a.type]} balance has not been set up yet. Ask your manager.`
  const shifts = counter.shifts(me.staff_member_id, a.from, a.to).filter(s => !s.absent && offDuring({ start_date: a.from, end_date: a.to, part: a.part }, s.start_time, s.end_time)).map(s => ({ start: s.start_time, end: s.end_time }))
  return { count, preview: { hours: count.hours, days: +count.days.toFixed(2), bases: count.bases, words: count.words, holidays: count.holidays, balance, no_balance, shifts, enough: !balance || balance.after >= -0.005 } }
}

/** Before sending: hours it uses, the balance now and then, and the shifts it lands on. Writes nothing. */
export async function previewLeave(me: Me, raw: Parameters<typeof checkAsk>[0], now = new Date()): Promise<({ ok: true } & LeavePreview) | No> {
  const s = await setup(me, raw, now); if ('ok' in s) return s
  const r = await look(me, s.ask, s.counter.today, s.counter, s.rows, now)
  return 'ok' in r ? r : { ok: true, ...r.preview }
}
async function setup(me: Me, raw: Parameters<typeof checkAsk>[0], now: Date): Promise<No | { ask: LeaveAsk; counter: LeaveCounter; rows: Row[] }> {
  const from = String(raw.start_date ?? '').slice(0, 10), to = String(raw.end_date ?? '').slice(0, 10)
  if (!real(from) || !real(to) || to < from || Date.parse(to) - Date.parse(from) > 366 * 86_400_000) return no((checkAsk(raw, '0000-01-01') as { error?: string }).error ?? 'Pick the first and the last day.')
  const [counter, rows] = await Promise.all([loadLeaveCounter(me.business_id, [me.staff_member_id], from, to, now), mine(me)]), c = checkAsk(raw, counter.today)
  if ('error' in c) return no(c.error)
  const hit = rows.find(l => over(l, c.ask))
  return hit ? no(overWords(hit), 409) : { ask: c.ask, counter, rows }
}

export async function askForLeave(me: Me, raw: Parameters<typeof checkAsk>[0], now = new Date()): Promise<{ ok: true; leave: { id: string; leave_type: string; start_date: string; end_date: string; days_taken: number; status: string }; preview: LeavePreview } | No> {
  const s = await setup(me, raw, now); if ('ok' in s) return s
  const a = s.ask, r = await look(me, a, s.counter.today, s.counter, s.rows, now); if ('ok' in r) return r
  if (!r.count.by_day.length) return no(r.count.holidays.length ? 'Those are public holidays or days you do not work, so there is no leave to take.' : 'You are not down to work then, so there is no leave to take. If you need to be sure of the time off, set it under “Days I can’t work”.')
  if (!r.preview.enough) return no(`That uses ${daysWords(r.count.days)} and you would have ${daysWords(Math.max(0, r.preview.balance!.then))} of ${KIND[a.type]} by then. Ask for fewer days, or talk to your manager.`)
  const { data, error } = await supabaseAdmin.from('staff_leave').insert({ business_id: me.business_id, staff_id: me.staff_member_id, leave_type: a.type, start_date: a.from, end_date: a.to, days_taken: r.count.days, status: 'pending', notes: partNote(a.part, a.note ?? null), created_at: now.toISOString() }).select('id,leave_type,start_date,end_date,days_taken,status').single()
  if (error) return no('Your request was not saved. Please try again.', 500)
  const leave = data as { id: string; leave_type: string; start_date: string; end_date: string; days_taken: number; status: string }
  // Two taps at the same moment both get past the look above. Each looks again now both are written, and the later one takes itself back.
  const twin = (await mine(me)).find(l => l.id !== leave.id && over(l, a) && (Date.parse(String(l.created_at)) < now.getTime() || (Date.parse(String(l.created_at)) === now.getTime() && l.id < leave.id)))
  if (twin) {
    const { error: back } = await supabaseAdmin.from('staff_leave').update({ status: 'cancelled' }).eq('id', leave.id).eq('business_id', me.business_id).eq('status', 'pending')
    if (back) console.error('[leave] the second of two requests could not be taken back:', leave.id, back.message)
    return no(overWords(twin), 409)
  }
  return { ok: true, leave, preview: r.preview }
}

/** Take back a request nobody has answered; for leave already approved, ask the manager to cancel it. */
export async function cancelLeave(me: Me, id: string, why: string | null, now = new Date()): Promise<{ ok: true; cancelled: boolean } | No> {
  const row = (await mine(me)).find(l => l.id === id)
  if (!row) {
    // Their own, already answered or taken back: say so. Anybody else's, and one that was never there, get the same answer.
    const { data: own, error } = await supabaseAdmin.from('staff_leave').select('id').eq('id', id).eq('business_id', me.business_id).eq('staff_id', me.staff_member_id).limit(1).maybeSingle()
    if (error) return no('That was not cancelled. Please try again.', 500)
    return own ? no('That request is not waiting any more. Refresh to see it.', 409) : no('That request was not found.', 404)
  }
  if (row.status === 'pending') {
    const { data, error } = await supabaseAdmin.from('staff_leave').update({ status: 'cancelled' }).eq('id', id).eq('business_id', me.business_id).eq('staff_id', me.staff_member_id).eq('status', 'pending').select('id')
    if (error) return no('That was not cancelled. Please try again.', 500)
    return data?.length ? { ok: true, cancelled: true } : no('Your manager has just answered it. Refresh to see.', 409)
  }
  const { today } = await loadLeaveCounter(me.business_id, [], row.start_date, row.start_date, now)
  if (row.end_date < today) return no('That leave has already been taken. Talk to your manager if it is wrong.', 409)
  if (readLeaveNotes(row.notes).cancel_asked) return { ok: true, cancelled: false }
  const { data, error } = await supabaseAdmin.from('staff_leave').update({ notes: withCancelAsk(row.notes, today, why) }).eq('id', id).eq('business_id', me.business_id).eq('staff_id', me.staff_member_id).eq('status', 'approved').select('id')
  if (error) return no('That was not sent. Please try again.', 500)
  return data?.length ? { ok: true, cancelled: false } : no('That has just changed. Refresh to see it.', 409)
}
