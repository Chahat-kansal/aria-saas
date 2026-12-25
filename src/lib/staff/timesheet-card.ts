/**
 * TEAM-7 (bars 22 and 23) — the timecard: one person, one week, on one screen. Pure and client-safe: the shape the screen
 * draws, and how a week is put together from facts that are already worked out elsewhere (timesheet-check.ts for each
 * timesheet and its pay by type, the published roster, approved and pending leave, leave balances, the edit history).
 * Nothing is priced here.
 *
 * Money sits under `pay_cents` and `pay_rate_cents` everywhere, the names team-actor.ts hidePay blanks for a manager who
 * may not see pay. Hours are never hidden.
 */
import type { Checked, SheetPayLine } from './timesheet-check'

export interface CardLine {
  /** award-pay.ts PayLineType, or 'leave'. */
  type: string
  hours: number | null
  pay_rate_cents: number | null
  pay_cents: number | null
  reason: string
}
export interface CardSheet {
  id: string; in: string; out: string | null; break_min: number; hours: number | null; pay_cents: number | null
  approved: boolean; running: boolean
  /** null = it can be changed; otherwise the sentence that says why not. */
  locked_why: string | null
  issues: string[]; lines: CardLine[]
}
export interface CardLeave { id: string; leave_type: string; status: string; hours: number | null; part: string | null }
export interface CardDay {
  day: string
  rostered: Array<{ start: string; end: string; break_min: number; role: string | null }>
  sheets: CardSheet[]
  leave: CardLeave[]
  /** Hours worked that day (finished timesheets). */
  total_hours: number
  /** The day's pay by type: the timesheets' lines put together, then any leave. */
  lines: CardLine[]
}
export interface CardBalance { leave_type: string; days: number; hours: number | null; as_at: string }
export interface Timecard {
  staff: { id: string; name: string; position: string | null; employment_type: string | null }
  from: string; to: string
  days: CardDay[]
  /** The week by pay type. */
  totals: CardLine[]
  total_hours: number
  pay_cents: number | null
  balances: CardBalance[]
  history: Array<{ day: string; text: string }>
  /** Job 9 — the closed pay period over this week, or null while it is open. */
  locked: { from: string; to: string; closed_at: string | null } | null
  /** Job 8 — the person said "these hours are right" for every timesheet of the week. */
  confirmed: boolean
  /** Every timesheet of the week is paid in an approved pay run. */
  paid: boolean
  /** Job 9 — fixes made after closing: old and new time, words, and the difference in pay. */
  corrections: Array<{ id: string; day: string; old: string; now: string; text: string; pay_cents: number | null }>
  /** Job 9 — the owner is asking: only the owner makes corrections. */
  is_owner?: boolean
  prev: { id: string; name: string } | null
  next: { id: string; name: string } | null
  /** False for a manager the owner has not let see pay: every dollar figure is blank, hours are not. */
  sees_pay: boolean
  roster_published: boolean
  /** 'approved' = every finished timesheet of the week is approved; 'waiting' = at least one is not; 'none' = no timesheets. */
  state: 'approved' | 'waiting' | 'none'
  /** Timesheets that can be approved as they stand (nothing wrong with them). */
  clean_ids: string[]
}

export const LEAVE_WORDS: Record<string, string> = { annual: 'Annual leave', sick: 'Sick and carer\u2019s leave', personal: 'Sick and carer\u2019s leave', compassionate: 'Compassionate leave', unpaid: 'Unpaid leave', long_service: 'Long service leave', parental: 'Parental leave', other: 'Other leave' }
export const LINE_WORDS: Record<string, string> = { ordinary: 'Ordinary', evening: 'Evening', early_morning: 'Early morning', saturday: 'Saturday', sunday: 'Sunday', public_holiday: 'Public holiday', overtime: 'Overtime', minimum_shift: 'Minimum shift top-up', missed_meal: 'Missed meal break', leave: 'Leave' }
const ORDER = ['ordinary', 'evening', 'early_morning', 'saturday', 'sunday', 'public_holiday', 'overtime', 'minimum_shift', 'missed_meal', 'leave']

/** Lines of the same type and rate become one: hours and dollars added. A blank (unknown) dollar figure on any part leaves the sum blank. */
export function mergeLines(lines: CardLine[]): CardLine[] {
  const groups = new Map<string, CardLine & { n: number; reasons: Set<string> }>()
  for (const l of lines) {
    const key = l.type + '|' + (l.pay_rate_cents ?? 'none')
    const g = groups.get(key)
    if (!g) groups.set(key, { ...l, n: 1, reasons: new Set([l.reason]) })
    else {
      g.hours = g.hours == null || l.hours == null ? null : +(g.hours + l.hours).toFixed(4)
      g.pay_cents = g.pay_cents == null || l.pay_cents == null ? null : g.pay_cents + l.pay_cents
      g.n++; g.reasons.add(l.reason)
    }
  }
  return [...groups.values()].map(({ n: _n, reasons, ...l }) => ({ ...l, reason: [...reasons].join(' ') }))
    .sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || (b.pay_rate_cents ?? 0) - (a.pay_rate_cents ?? 0))
}

export const sheetLines = (lines: SheetPayLine[] | undefined): CardLine[] => (lines ?? []).map(l => ({ type: l.type, hours: l.hours, pay_rate_cents: l.pay_rate_cents, pay_cents: l.pay_cents, reason: l.reason }))

/** One finished or running timesheet as the card shows it. */
export function cardSheet(k: Checked, lockedWhy: string | null): CardSheet {
  return { id: k.id, in: k.from, out: k.to, break_min: k.break_min ?? 0, hours: k.to ? k.hours : null, pay_cents: k.pay_cents, approved: k.approved, running: k.running, locked_why: lockedWhy, issues: k.issues.map(i => i.text), lines: sheetLines(k.pay_lines) }
}

const hm = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` }
/** 7.5 → "7:30". The contract's `data-value` for a day total is the hours as a plain number; this is what a person reads. */
export const hoursWords = (h: number | null) => (h == null ? '' : hm(h))
export const money = (c: number | null | undefined) => (c == null ? '' : '$' + (c / 100).toFixed(2))
