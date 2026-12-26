/**
 * TEAM-7 — THE ONE REQUESTS INBOX: every request waiting on the owner, whatever it is about, with what they need to answer it (the leave balance and
 * who else is off; what a shift change costs). It answers nothing itself: a yes or no goes through the routes that already decide leave and shift
 * requests, and those change the roster. Server only; the caller has checked who is asking.
 *
 * Availability is here only once staff_availability has a status; until then a "can't work" saves straight away and nothing waits (availability-requests.ts).
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { costChange } from './attention'
import { accrualStatus } from './leave-accrual'
import { loadLeaveBalances } from './leave-balance'
import { availabilityIsAsked, loadAvailabilityAsks } from './availability-requests'
import { clashesWithAvailability, shiftInstant } from './roster-shape'
import { requestWords, stageOf } from './shift-requests'
import { loadPicture, loadRequests } from './shift-requests-store'
import { readLeaveNotes } from './leave-notes'
import { partOf, type Window } from './time-off'
import { allRows } from '@/lib/pos/read-all'

export interface LeaveRequest {
  kind: 'leave'; id: string; staff_id: string; name: string; type: string; from: string; to: string; part: Window | null; note: string | null;
  balance: { /** null = no balance has been set, so it is not known. */ days: number | null; words: string }
  /** Approving texts them, through the route that always has: they have a mobile on file. */ texts: boolean
  others: string[]; /** Shifts they are rostered on in that time. */ shifts: number
}
export interface ShiftAsk { kind: 'swap' | 'open-shift'; id: string; staff_id: string; words: string; message: string | null; cost_cents: number | null; /** The shift has begun, so a yes is too late. */ passed: boolean }
/** Only once the database can hold one (availability-requests.ts). */
export interface AvailabilityRequest { kind: 'availability'; id: string; staff_id: string; name: string; words: string; note: string | null; /** Their rostered shifts it lands on in the next four weeks. */ shifts: number }
/** TEAM-8 — approved leave the person has asked to cancel. A yes gives them their shifts back. */
export interface CancelLeave { kind: 'leave-cancel'; id: string; staff_id: string; name: string; type: string; from: string; to: string; part: Window | null; note: string | null; asked_on: string }
export type InboxRow = LeaveRequest | ShiftAsk | AvailabilityRequest | CancelLeave
export interface Inbox { count: number; rows: InboxRow[]; /** Waiting on a colleague's own yes first. */ with_colleague: number; owner: boolean; /** False = a "can't work" still counts at once, so there is nothing to answer. */ availability_asks: boolean }

const pool = (t: string) => (t === 'personal' ? 'sick' : t), kindWords = (t: string) => t.replace(/_/g, ' ')
/** The balance this leave would come off. Unpaid and other leave comes off none, so what they have in annual leave is said instead. */
export function balanceFor(type: string, employment: string | null, mine: Array<{ leave_type: string; remaining_days: number }>): LeaveRequest['balance'] {
  const from = type === 'annual' || pool(type) === 'sick' ? pool(type) : 'annual', b = mine.find(x => pool(x.leave_type) === from), name = from === 'sick' ? 'sick and carer’s' : 'annual', tail = pool(type) === from ? '' : `. ${kindWords(type)[0].toUpperCase()}${kindWords(type).slice(1)} leave does not come off it`
  if (b) return { days: b.remaining_days, words: `${b.remaining_days} days of ${name} leave left${tail}` }
  if (accrualStatus(employment).status === 'casual') return { days: 0, words: 'Casual, so no paid leave builds up' }
  return { days: null, words: `Balance not known: no ${name} leave balance has been set for them` }
}

export async function loadInbox(bid: string, who: { owner: boolean; staffId: string | null }, now = new Date()): Promise<Inbox> {
  const [leaveQ, staffQ, balances, givenQ] = await Promise.all([
    supabaseAdmin.from('staff_leave').select('id,staff_id,end_date').eq('business_id', bid).eq('status', 'pending').order('start_date').limit(200),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,employment_type,mobile').eq('business_id', bid), loadLeaveBalances(bid, undefined, now),
    allRows<{ id: string; staff_id: string; leave_type: string; start_date: string; end_date: string; notes: string | null }>(supabaseAdmin.from('staff_leave').select('id,staff_id,leave_type,start_date,end_date,notes').eq('business_id', bid).eq('status', 'approved').gte('end_date', addDaysYmd(now.toISOString().slice(0, 10), -1)).order('id')),
  ])
  if (givenQ.error) throw new Error('staff_leave read failed: ' + givenQ.error.message)
  if (leaveQ.error) throw new Error('staff_leave read failed: ' + leaveQ.error.message)
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const people = new Map(((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string | null; preferred_name: string | null; employment_type: string | null; mobile: string | null }>).map(p => [p.id, p]))
  const name = (id: string | null) => { const p = id ? people.get(id) : undefined; return p ? `${p.preferred_name || p.first_name} ${p.last_name ?? ''}`.trim() : 'Someone' }
  // Far enough ahead to hold the last request waiting, so who else is off and which shifts it lands on are never cut short.
  const last = ((leaveQ.data ?? []) as Array<{ end_date: string }>).reduce((m, l) => (l.end_date > m ? l.end_date : m), '')
  const base = await loadPicture(bid, undefined, undefined, now), { today, timezone: tz } = base, far = addDaysYmd(today, 28)
  const pic = last > far ? await loadPicture(bid, today, last, now) : base
  const leave = pic.leave.filter(l => l.status === 'pending' && l.end_date >= today).map((l): LeaveRequest => ({
    kind: 'leave', id: l.id, staff_id: l.staff_id, name: name(l.staff_id), type: kindWords(l.leave_type), from: l.start_date, to: l.end_date, part: l.part ?? null, note: readLeaveNotes((l as { notes?: string | null }).notes).note,
    texts: !!people.get(l.staff_id)?.mobile,
    balance: balanceFor(l.leave_type, people.get(l.staff_id)?.employment_type ?? null, balances.filter(b => b.staff_member_id === l.staff_id)),
    others: [...new Set(pic.leave.filter(o => o.status === 'approved' && o.staff_id !== l.staff_id && o.start_date <= l.end_date && o.end_date >= l.start_date).map(o => name(o.staff_id)))].sort(),
    shifts: pic.days.shifts.filter(s => s.staff_member_id === l.staff_id && !s.absent && s.start_time.slice(0, 10) >= l.start_date && s.start_time.slice(0, 10) <= l.end_date).length,
  })).sort((a, b) => a.from.localeCompare(b.from))
  // Swaps, offers and open shifts are the owner's to answer. One whose shift has begun is still waiting for a word, so it stays until it gets one.
  const asks = who.owner ? (await loadRequests(bid, addDaysYmd(today, -7))).filter(r => r.status === 'pending') : [], ready = asks.filter(r => stageOf(r) === 'owner'), started = (r: (typeof asks)[number]) => shiftInstant(r.detail.shift.start, tz).getTime() <= now.getTime()
  const costs = await Promise.all(ready.map((r, i) => (i < 20 && !started(r) ? costChange(bid, r) : { change: null })))
  const shift = ready.map((r, i): ShiftAsk => ({ kind: r.detail.kind === 'claim' ? 'open-shift' : 'swap', id: r.id, staff_id: String(r.requester_id), words: requestWords(r, name), message: r.detail.message, cost_cents: costs[i].change, passed: started(r) })).sort((a, b) => Number(a.passed) - Number(b.passed))
  const availability_asks = await availabilityIsAsked(), can = who.owner ? await loadAvailabilityAsks(bid, today) : []
  const avail = can.map((a): AvailabilityRequest => ({ kind: 'availability', id: a.id, staff_id: a.staff_id, name: name(a.staff_id), words: a.words, note: a.reason, shifts: base.days.shifts.filter(s => s.staff_member_id === a.staff_id && !s.absent && s.start_time.slice(0, 10) >= today && a.rows.some(r => clashesWithAvailability(r, s.start_time, s.end_time))).length }))
  const cancel = (givenQ.data ?? []).flatMap((l): CancelLeave[] => { const said = readLeaveNotes(l.notes); return said.cancel_asked && l.end_date >= today ? [{ kind: 'leave-cancel', id: l.id, staff_id: l.staff_id, name: name(l.staff_id), type: kindWords(l.leave_type), from: l.start_date, to: l.end_date, part: partOf(l), note: said.cancel_asked.why, asked_on: said.cancel_asked.on }] : [] })
  // A manager never answers their own.
  const rows = [...leave, ...cancel, ...avail, ...shift].filter(r => !who.staffId || r.staff_id !== who.staffId)
  return { count: rows.length, rows, with_colleague: asks.filter(r => stageOf(r) === 'colleague' && !started(r)).length, owner: who.owner, availability_asks }
}
