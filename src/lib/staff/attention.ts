/**
 * TEAM-1 — WHAT NEEDS THE OWNER, about the team, in the order it would hurt. One read behind the "Needs you" card.
 * Facts only: every line comes from a stored row. No model call, no message sent. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { getRevenueForRange } from '@/lib/aria/revenue-snapshot'
import { costFor } from './cover'
import { shiftInstant } from './roster-shape'
import { shiftForClockIn } from './rostered'
import { venueMonday } from './schedule-week'
import { requestWords, stageOf, type ShiftRequest } from './shift-requests'
import { loadPicture, loadRequests } from './shift-requests-store'
import { currentDocs, expiryState, loadStaffDocs, DOC_TYPES } from './staff-docs'
import { comingUp } from './people-store'
import type { DueDate } from './people'
import { loadCheckedDays } from './timesheet-check-load'

const CONFIRM_WITHIN_H = 48
const LATE_AFTER_MIN = 10

export interface LabourWeek { from: string; to: string; worked_cents: number; unknown_pay: number; hours: number; sales: number; pct: number | null; days: Array<{ date: string; worked_cents: number; hours: number }> }
export interface Attention {
  today: string; timezone: string
  cant_work: Array<{ shift_id: string; name: string; reason: string | null; start: string; end: string; role: string | null }>
  requests: Array<{ id: string; words: string; message: string | null; cost_change_cents: number | null; cost_known: boolean }>
  with_colleague: number
  open: Array<{ id: string; start: string; end: string; role: string | null; asked: number }>
  not_confirmed: Array<{ name: string; start: string }>
  late_now: Array<{ name: string; start: string; minutes: number }>
  on_now: Array<{ name: string; since: string }>
  leave: Array<{ id: string; name: string; type: string; from: string; to: string; shifts_affected: number }>
  papers: Array<{ staff_id: string; name: string; what: string; words: string; expired: boolean; next_shift: string | null }>
  /** TEAM-3 — dates about people that are due within a week or already past (people.ts). null = could not be read. */
  dates: DueDate[] | null
  sheets: { look: number; clean: number; weeks: string[] }
  labour: LabourWeek
}

export function labourWeek(from: string, to: string, sheets: Array<{ date: string; pay_cents: number | null; hours: number | null }>, sales: number): LabourWeek {
  const days = new Map<string, { worked_cents: number; hours: number }>()
  let unknown = 0
  for (const s of sheets) {
    if (s.hours === null) continue
    const d = days.get(s.date) ?? { worked_cents: 0, hours: 0 }
    d.hours += s.hours
    if (s.pay_cents === null) unknown++; else d.worked_cents += s.pay_cents
    days.set(s.date, d)
  }
  const worked = [...days.values()].reduce((t, d) => t + d.worked_cents, 0)
  // One person with no pay rate makes the percentage a guess, so there is none.
  return { from, to, worked_cents: worked, unknown_pay: unknown, hours: +[...days.values()].reduce((t, d) => t + d.hours, 0).toFixed(1), sales, pct: sales > 0 && worked > 0 && !unknown ? +(worked / 100 / sales * 100).toFixed(1) : null, days: [...days].sort().map(([date, d]) => ({ date, worked_cents: d.worked_cents, hours: +d.hours.toFixed(1) })) }
}

export async function costChange(businessId: string, r: ShiftRequest): Promise<{ change: number | null; known: boolean }> {
  const s = r.detail.shift
  const g = (x: typeof s) => ({ id: x.shift_id, start: x.start, end: x.end, break_minutes: x.break_minutes ?? 0, role: x.role })
  if (r.detail.kind === 'claim') { const c = (await costFor(businessId, g(s), [String(r.requester_id)])).get(String(r.requester_id)) ?? null; return { change: c, known: c !== null } }
  const a = String(r.requester_id), b = String(r.target_id)
  const mine = await costFor(businessId, g(s), [a, b])
  const theirs = r.detail.theirs ? await costFor(businessId, g(r.detail.theirs), [a, b]) : null
  const all = [mine.get(a), mine.get(b), ...(theirs ? [theirs.get(a), theirs.get(b)] : [])]
  if (all.some(v => v == null)) return { change: null, known: false }
  return { change: (mine.get(b)! - mine.get(a)!) + (theirs ? theirs.get(a)! - theirs.get(b)! : 0), known: true }
}

export async function loadAttention(businessId: string, now = new Date()): Promise<Attention> {
  const pic = await loadPicture(businessId, undefined, undefined, now), { today, timezone: tz } = pic
  const monday = venueMonday(tz, now), lastMonday = addDaysYmd(monday, -7)
  const [requests, checked, docs, staffQ, sales, dates] = await Promise.all([
    loadRequests(businessId, today), loadCheckedDays(businessId, lastMonday, today, { now }), loadStaffDocs(businessId),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,status').eq('business_id', businessId),
    getRevenueForRange(businessId, monday, today, tz),
    comingUp(businessId, today, 7).catch(e => { console.error('[attention] people dates failed:', e instanceof Error ? e.message : e); return null }),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const people = new Map(((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string; preferred_name: string | null; status: string | null }>).map(p => [p.id, p]))
  const name = (id: string | null) => { const p = id ? people.get(id) : undefined; return p ? `${p.preferred_name || p.first_name} ${p.last_name}`.trim() : 'Someone' }
  const instant = (s: string) => shiftInstant(s, tz).getTime(), t = now.getTime()
  const coming = pic.days.shifts.filter(s => s.published && instant(s.end_time) > t)
  const ready = requests.filter(r => stageOf(r) === 'owner' && instant(r.detail.shift.start) > t)
  const costs = await Promise.all(ready.slice(0, 20).map(r => costChange(businessId, r)))

  // "Late" only means something where people clock in.
  const clocks = checked.sheets.length > 0
  const clocked = checked.sheets.filter(s => s.date >= addDaysYmd(today, -1))
  const late = !clocks ? [] : coming.filter(s => t - instant(s.start_time) > LATE_AFTER_MIN * 60_000 && !s.declined_at
    && !clocked.some(c => c.staff_member_id === s.staff_member_id && shiftForClockIn([s], c.staff_member_id, `${c.date}T${c.from}`)))
  const leave = pic.leave.filter(l => l.status === 'pending' && l.end_date >= today)
  const papers = currentDocs(docs).filter(d => people.get(d.staff_id)?.status === 'active').map(d => ({ d, e: expiryState(d.expiry, today) })).filter(x => x.e.state === 'expired' || x.e.state === 'soon')
  const waiting = checked.sheets.filter(s => !s.approved && !s.running)
  return {
    today, timezone: tz,
    cant_work: coming.filter(s => s.declined_at && s.source === 'roster' && instant(s.start_time) > t).map(s => ({ shift_id: s.id, name: s.staff_name, reason: s.decline_reason ?? null, start: s.start_time, end: s.end_time, role: s.role })),
    requests: ready.slice(0, 20).map((r, i) => ({ id: r.id, words: requestWords(r, name), message: r.detail.message, cost_change_cents: costs[i].change, cost_known: costs[i].known })),
    with_colleague: requests.filter(r => stageOf(r) === 'colleague' && instant(r.detail.shift.start) > t).length,
    open: pic.days.open.filter(o => instant(o.start_time) > t).map(o => ({ id: o.id, start: o.start_time, end: o.end_time, role: o.role, asked: ready.filter(r => r.detail.kind === 'claim' && r.detail.shift.shift_id === o.id).length })),
    not_confirmed: coming.filter(s => s.source === 'roster' && !s.confirmed_by_staff && !s.declined_at && instant(s.start_time) > t && instant(s.start_time) - t < CONFIRM_WITHIN_H * 3600_000).map(s => ({ name: s.staff_name, start: s.start_time })),
    late_now: late.map(s => ({ name: s.staff_name, start: s.start_time, minutes: Math.round((t - instant(s.start_time)) / 60_000) })),
    on_now: checked.sheets.filter(s => s.running).map(s => ({ name: s.name, since: s.from })),
    leave: leave.map(l => ({ id: l.id, name: name(l.staff_id), type: l.leave_type, from: l.start_date, to: l.end_date, shifts_affected: coming.filter(s => s.staff_member_id === l.staff_id && s.start_time.slice(0, 10) >= l.start_date && s.start_time.slice(0, 10) <= l.end_date).length })),
    papers: papers.sort((a, b) => String(a.d.expiry).localeCompare(String(b.d.expiry))).map(({ d, e }) => ({ staff_id: d.staff_id, name: name(d.staff_id), what: d.type in DOC_TYPES && d.type !== 'other' ? DOC_TYPES[d.type as keyof typeof DOC_TYPES] : d.name, words: e.words, expired: e.state === 'expired', next_shift: coming.find(s => s.staff_member_id === d.staff_id && instant(s.start_time) > t)?.start_time ?? null })),
    dates,
    sheets: { look: waiting.filter(s => s.issues.length).length, clean: waiting.filter(s => s.clean).length, weeks: [...new Set(waiting.map(s => (s.date >= monday ? monday : lastMonday)))].sort() },
    labour: labourWeek(monday, today, checked.sheets.filter(s => s.date >= monday), sales.revenue),
  }
}
