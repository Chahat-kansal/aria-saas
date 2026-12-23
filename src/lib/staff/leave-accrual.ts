/**
 * TEAM-3 — leave that builds up by itself, under the National Employment Standards. Pure: no reads, no clock.
 *
 * EVERY RULE HERE WAS READ ON fairwork.gov.au ON 23 DEC 2026 (links in NES_LEAVE.sources):
 *  - Annual leave: "Full-time and part-time employees get 4 weeks of annual leave, based on their ordinary hours of work."
 *    It "accumulates gradually during the year", from the first day, and unused leave rolls over. 4 weeks in 52 = 1/13 of ordinary hours.
 *  - Sick and carer's leave: 10 days a year full-time, pro rata part-time; "1/26 of an employee's ordinary hours of work in a year".
 *    Fair Work's own example: 38 hours a week earns 76 hours, so a full-time day is 7.6 hours.
 *  - Casuals get neither. "Ordinary hours are the hours worked by an employee that don't include overtime"; the weekly maximum is 38.
 *  - Annual leave keeps building on paid leave and does not build on unpaid leave or unpaid parental leave.
 *  - Long service leave comes from state and territory law, so Aria shows it as unknown rather than guess.
 *
 * NEVER AGAINST THE EMPLOYEE: a week counts the larger of the agreed hours (less unpaid leave) and the approved hours plus
 * paid leave, up to 38. Leave of a kind Aria cannot classify counts as paid. Totals round up, never down.
 */
import { addDaysYmd } from '@/lib/date-au'
import { mondayOf } from './schedule-week'

export const NES_LEAVE = {
  read_on: '2026-12-23',
  annual_per_ordinary_hour: 4 / 52,
  personal_per_ordinary_hour: 1 / 26,
  max_ordinary_week_hours: 38,
  full_time_day_hours: 7.6,
  sources: {
    annual: 'https://www.fairwork.gov.au/leave/annual-leave',
    personal: 'https://www.fairwork.gov.au/leave/sick-and-carers-leave/paid-sick-and-carers-leave',
    hours: 'https://www.fairwork.gov.au/employment-conditions/hours-of-work-breaks-and-rosters/hours-of-work',
    long_service: 'https://www.fairwork.gov.au/leave/long-service-leave',
    leave_pay: 'https://www.fairwork.gov.au/leave/annual-leave/payment-for-annual-leave',
    final_pay: 'https://www.fairwork.gov.au/ending-employment/notice-and-final-pay/final-pay',
  },
} as const

export const LONG_SERVICE_NOTE = 'Long service leave is set by state and territory law, not the national standards. Aria does not work it out: ask your state long service leave agency or your accountant.'

export interface AccrualPerson { employment_type: string | null; week_hours: number | null; day_hours: number | null }
export interface AccrualSheet { date: string; hours: number; approved: boolean }
export interface AccrualLeave { leave_type: string; start_date: string; end_date: string; days_taken: number }
export interface AccrualLine {
  week_start: string; from: string; to: string
  worked: number; waiting: number; paid_leave: number; unpaid_leave: number
  agreed: number | null; ordinary: number; capped: boolean
  annual: number; personal: number; why: string
}
export type AccrualStatus = 'accrues' | 'casual' | 'not_employee' | 'unknown_type'
export interface Accrual {
  status: AccrualStatus; reason: string | null; since: string; until: string
  week_hours: number | null; day_hours: number | null
  lines: AccrualLine[]; ordinary_hours: number; annual_hours: number; personal_hours: number
  annual_days: number | null; personal_days: number | null; waiting_hours: number; notes: string[]
}

const UNPAID = new Set(['unpaid', 'parental'])
const r2 = (x: number) => Math.round(x * 100) / 100
/** Round up to two places: a balance is never shaved. */
export const up2 = (x: number) => Math.ceil(x * 100 - 1e-6) / 100
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000)
const h = (x: number) => `${r2(x)} h`

export function weekHoursOf(p: AccrualPerson): number | null {
  if (p.week_hours && p.week_hours > 0) return Math.min(p.week_hours, NES_LEAVE.max_ordinary_week_hours)
  return p.employment_type === 'full_time' ? NES_LEAVE.max_ordinary_week_hours : null
}
export function dayHoursOf(p: AccrualPerson): number | null {
  if (p.day_hours && p.day_hours > 0) return p.day_hours
  return p.employment_type === 'full_time' ? r2((weekHoursOf(p) ?? NES_LEAVE.max_ordinary_week_hours) / 5) : null
}

export function accrualStatus(employmentType: string | null): { status: AccrualStatus; reason: string | null } {
  const t = String(employmentType ?? '')
  if (t === 'full_time' || t === 'part_time') return { status: 'accrues', reason: null }
  if (t === 'casual') return { status: 'casual', reason: 'Casual employees do not get paid annual leave or paid sick and carer’s leave.' }
  if (t === 'contractor' || t === 'volunteer') return { status: 'not_employee', reason: 'Paid leave under the national standards is for employees, so nothing builds up here.' }
  return { status: 'unknown_type', reason: 'Employment type is not recorded, so Aria cannot tell whether leave builds up. Set it on their profile.' }
}

/**
 * Leave built up from `since` (inclusive) to `until` (inclusive), week by week (Monday to Sunday on the venue's calendar).
 * `sheets` are finished timesheets by venue date; `leave` is approved leave.
 */
export function accrueLeave(p: AccrualPerson, since: string, until: string, sheets: AccrualSheet[], leave: AccrualLeave[]): Accrual {
  const { status, reason } = accrualStatus(p.employment_type)
  const weekHours = weekHoursOf(p), dayHours = dayHoursOf(p)
  const base: Accrual = { status, reason, since, until, week_hours: weekHours, day_hours: dayHours, lines: [], ordinary_hours: 0, annual_hours: 0, personal_hours: 0, annual_days: null, personal_days: null, waiting_hours: 0, notes: [] }
  if (status !== 'accrues' || since > until) return base

  const notes = new Set<string>()
  if (weekHours == null) notes.add('Agreed weekly hours are not set, so each week counts the approved hours only. A public holiday or a missing timesheet would not be counted: set the agreed hours to cover those.')
  if (dayHours == null) notes.add('Usual day length is not set, so this is shown in hours and is not yet added to the balance in days.')

  // Leave days spread evenly over the dates they cover.
  const leaveOn = (date: string, unpaid: boolean) => leave.reduce((s, l) => {
    if (UNPAID.has(l.leave_type) !== unpaid || l.start_date > date || l.end_date < date || !(Number(l.days_taken) > 0)) return s
    return s + Number(l.days_taken) / (daysBetween(l.start_date, l.end_date) + 1)
  }, 0)

  for (let ws = mondayOf(since); ws <= until; ws = addDaysYmd(ws, 7)) {
    const from = ws < since ? since : ws, we = addDaysYmd(ws, 6), to = we > until ? until : we
    const days = daysBetween(from, to) + 1
    let worked = 0, waiting = 0, paidDays = 0, unpaidDays = 0
    for (const s of sheets) if (s.date >= from && s.date <= to && s.hours > 0) { if (s.approved) worked += s.hours; else waiting += s.hours }
    for (let d = from; d <= to; d = addDaysYmd(d, 1)) { paidDays += leaveOn(d, false); unpaidDays += leaveOn(d, true) }
    const paidLeave = dayHours != null ? paidDays * dayHours : 0, unpaidLeave = dayHours != null ? unpaidDays * dayHours : 0
    if (paidDays > 0 && dayHours == null) notes.add('Paid leave taken in this time is not counted as hours until the usual day length is set.')
    const agreed = weekHours != null ? Math.max(0, weekHours * days / 7 - unpaidLeave) : null
    const seen = worked + paidLeave, raw = Math.max(agreed ?? 0, seen)
    const ordinary = Math.min(NES_LEAVE.max_ordinary_week_hours, raw), capped = raw > NES_LEAVE.max_ordinary_week_hours + 1e-9
    const parts: string[] = []
    if (agreed != null && agreed >= seen) parts.push(`${h(agreed)} agreed${unpaidLeave > 0 ? ` (after ${h(unpaidLeave)} unpaid leave)` : ''}${seen > 0 ? `; ${h(seen)} on record` : ''}`)
    else { if (worked > 0) parts.push(`${h(worked)} approved`); if (paidLeave > 0) parts.push(`${h(paidLeave)} paid leave`); if (!parts.length) parts.push('no approved hours') }
    if (capped) parts.push('counted as 38: hours over 38 a week are overtime and earn no leave')
    if (waiting > 0) parts.push(`${h(waiting)} waiting for approval, not counted yet`)
    base.lines.push({
      week_start: ws, from, to, worked: r2(worked), waiting: r2(waiting), paid_leave: r2(paidLeave), unpaid_leave: r2(unpaidLeave),
      agreed: agreed == null ? null : r2(agreed), ordinary: r2(ordinary), capped,
      annual: ordinary * NES_LEAVE.annual_per_ordinary_hour, personal: ordinary * NES_LEAVE.personal_per_ordinary_hour, why: parts.join('; '),
    })
    base.ordinary_hours += ordinary; base.waiting_hours += waiting
  }
  base.annual_hours = up2(base.ordinary_hours * NES_LEAVE.annual_per_ordinary_hour)
  base.personal_hours = up2(base.ordinary_hours * NES_LEAVE.personal_per_ordinary_hour)
  base.ordinary_hours = r2(base.ordinary_hours); base.waiting_hours = r2(base.waiting_hours)
  if (dayHours != null) { base.annual_days = up2(base.annual_hours / dayHours); base.personal_days = up2(base.personal_hours / dayHours) }
  for (const l of base.lines) { l.annual = r2(l.annual); l.personal = r2(l.personal) }
  base.notes = [...notes]
  return base
}

export interface LiabilityInput { staff_member_id: string; name: string; remaining_days: number | null; day_hours: number | null; rate_cents: number | null }
export interface Liability {
  total_cents: number; counted: number
  people: Array<{ staff_member_id: string; name: string; hours: number; rate_cents: number; cents: number }>
  unknown: Array<{ staff_member_id: string; name: string; why: string }>
  notes: string[]
}

/**
 * What unused annual leave would cost to pay out today: hours owed at the base rate. Fair Work: leave is paid at the "base pay
 * rate", unused annual leave is paid out when employment ends, and "sick and carer's leave is not paid out". Leave loading is
 * only owed where an award or agreement gives it, and Aria does not know that, so it is left out and said.
 */
export function leaveLiability(rows: LiabilityInput[]): Liability {
  const out: Liability = { total_cents: 0, counted: 0, people: [], unknown: [], notes: ['Annual leave only: sick and carer’s leave is not paid out when someone leaves.', 'Leave loading is not included. Add it if your award or agreement pays it.', LONG_SERVICE_NOTE] }
  for (const r of rows) {
    if (r.remaining_days == null) { out.unknown.push({ staff_member_id: r.staff_member_id, name: r.name, why: 'no balance set' }); continue }
    if (r.day_hours == null) { out.unknown.push({ staff_member_id: r.staff_member_id, name: r.name, why: 'usual day length not set' }); continue }
    if (!r.rate_cents || r.rate_cents <= 0) { out.unknown.push({ staff_member_id: r.staff_member_id, name: r.name, why: 'no pay rate on file' }); continue }
    const hours = up2(Math.max(0, r.remaining_days) * r.day_hours), cents = Math.ceil(hours * r.rate_cents - 1e-6)
    out.people.push({ staff_member_id: r.staff_member_id, name: r.name, hours, rate_cents: r.rate_cents, cents }); out.total_cents += cents; out.counted++
  }
  return out
}
