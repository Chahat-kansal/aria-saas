/**
 * M15 PAYDAY-SUPER — for one approved pay run: how much super, to whose fund, by which date, and whether somebody has marked it as sent.
 * Pure. The date rule is superDueDate (pay-extras.ts); this file never works out a date of its own. Aria sends no money and lodges nothing:
 * "sent" is what a person told Aria, and it is not the same as "the fund has it".
 *
 * WHERE THE MARK LIVES: a line in the run's own notes, like "Marked as paid" (pay-paid.ts), naming each person, because one person without a
 * fund must not hold up the rest or hide behind them. docs/aria/ddl-pack/30_super_sent.sql would give it a place of its own.
 */
import { addDaysYmd } from '@/lib/date-au'
import { PAYDAY_SUPER, superDueDate } from './pay-extras'
import type { PayrollLineItem } from './payroll'

export type SuperPersonState = 'sent' | 'sent_late' | 'late' | 'soon' | 'owed' | 'no_date'
export interface SuperPerson {
  key: string; staff_member_id: string | null; name: string; cents: number; fund: string | null
  /** The day the fund must have it. null = no Payday Super date applies (pay before 1 July 2026). */
  due: string | null
  /** Set when the longer time for a new employee's first payment was used. */
  longer: string | null; sent_on: string | null; state: SuperPersonState
}
export interface SuperRun {
  run_id: string; period_start: string; period_end: string; pay_day: string
  /** false = nobody has marked the run as paid, so the day it was approved is used. */
  pay_day_sure: boolean
  total_cents: number; unsent_cents: number
  /** The earliest date among the people still unsent. */
  due: string | null; note: string | null; holidays_unknown: boolean
  state: 'nothing' | 'sent' | 'late' | 'soon' | 'owed' | 'no_date'; no_fund: string[]; people: SuperPerson[]
}
type Line = Pick<PayrollLineItem, 'staff_member_id' | 'staff_name' | 'super_cents'>
type Person = { start_date: string | null; fund: { name: string } | null } | undefined
export interface SuperRunIn { id: string; period_start: string; period_end: string; /** The day of approval at the venue. */ paid_on: string | null; marked_paid_on?: string | null; notes?: string | null }

/** Warn from this many days before the date. */
export const SOON_DAYS = 5
const SENT = /^Super marked as sent on (\d{4}-\d{2}-\d{2}): (.+)$/

/** Each line's name on this run. Two people with one name are told apart by the order of the lines, which does not change once a run is approved. */
export function superKeys(lines: Array<Pick<Line, 'staff_name'>>): string[] {
  const seen = new Map<string, number>()
  return lines.map(l => { const n = String(l.staff_name ?? '').replace(/[;\n]+/g, ' ').replace(/\s+/g, ' ').trim() || 'No name', k = (seen.get(n) ?? 0) + 1; seen.set(n, k); return k > 1 ? `${n} (${k})` : n })
}
export function superSent(notes: unknown): Map<string, string> {
  const out = new Map<string, string>()
  for (const l of String(notes ?? '').split('\n')) { const m = l.match(SENT); if (m) for (const n of m[2].split('; ')) out.set(n, m[1]) }
  return out
}
/** The notes with these people marked as sent on that day, or with their mark taken off (`on` = null). Every other line is kept. */
export function withSuperSent(notes: unknown, keys: string[], on: string | null): string {
  const marks = superSent(notes); for (const k of keys) { if (on) marks.set(k, on); else marks.delete(k) }
  const days = new Map<string, string[]>(); for (const [k, d] of marks) days.set(d, [...(days.get(d) ?? []), k])
  return [...withoutSuperSent(notes).split('\n').filter(Boolean), ...[...days].sort().map(([d, k]) => `Super marked as sent on ${d}: ${k.join('; ')}`)].join('\n')
}
/** For screens that print a run's notes: the super marks have a place of their own. */
export const withoutSuperSent = (notes: unknown): string => String(notes ?? '').split('\n').filter(l => !SENT.test(l)).join('\n').trim()

/**
 * A new employee's first payment to their fund has 20 business days. Aria can only see that where the person's start date falls inside the days
 * this run pays. Anybody else gets the ordinary, earlier date.
 */
const startedIn = (p: Person, r: SuperRunIn) => !!p?.start_date && p.start_date.slice(0, 10) >= r.period_start.slice(0, 10) && p.start_date.slice(0, 10) <= r.period_end.slice(0, 10)

/** The later date a new employee's first payment gives them, by person: a pay after it is not due any earlier. Runs in any order. */
export function longerFor(runs: Array<{ run: SuperRunIn; lines: Line[] }>, people: Record<string, Person>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const { run, lines } of [...runs].sort((a, b) => dayOf(a.run).localeCompare(dayOf(b.run)))) for (const l of lines) {
    if (!l.staff_member_id || out[l.staff_member_id] || !(l.super_cents > 0) || !dayOf(run) || !startedIn(people[l.staff_member_id], run)) continue
    const d = superDueDate(dayOf(run), PAYDAY_SUPER.first_business_days); if (d.due) out[l.staff_member_id] = d.due
  }
  return out
}
const dayOf = (r: SuperRunIn) => r.marked_paid_on ?? r.paid_on ?? ''

/** null = the run is not approved, so no pay day exists yet. */
export function superForRun(run: SuperRunIn, lines: Line[], people: Record<string, Person>, today: string, longer: Record<string, string> = longerFor([{ run, lines }], people)): SuperRun | null {
  const payDay = dayOf(run)
  if (!payDay) return null
  const base = superDueDate(payDay), marks = superSent(run.notes), keys = superKeys(lines)
  const list = lines.flatMap((l, i): SuperPerson[] => {
    if (!(l.super_cents > 0)) return []
    const p = l.staff_member_id ? people[l.staff_member_id] : undefined, more = l.staff_member_id && base.due && longer[l.staff_member_id] > base.due ? longer[l.staff_member_id] : null
    const due = more ?? base.due, sent = marks.get(keys[i]) ?? null
    const state: SuperPersonState = sent ? (due && sent > due ? 'sent_late' : 'sent') : !due ? 'no_date' : today > due ? 'late' : addDaysYmd(today, SOON_DAYS) >= due ? 'soon' : 'owed'
    return [{ key: keys[i], staff_member_id: l.staff_member_id ?? null, name: l.staff_name, cents: l.super_cents, fund: p?.fund?.name ?? null, due, longer: more, sent_on: sent, state }]
  })
  const left = list.filter(p => !p.sent_on), has = (s: SuperPersonState) => left.some(p => p.state === s)
  return {
    run_id: run.id, period_start: run.period_start, period_end: run.period_end, pay_day: payDay, pay_day_sure: !!run.marked_paid_on,
    total_cents: list.reduce((s, p) => s + p.cents, 0), unsent_cents: left.reduce((s, p) => s + p.cents, 0),
    due: left.map(p => p.due).filter((x): x is string => !!x).sort()[0] ?? null, note: 'note' in base ? base.note : null, holidays_unknown: 'holidays_unknown' in base,
    state: !list.length ? 'nothing' : !left.length ? 'sent' : has('late') ? 'late' : has('soon') ? 'soon' : has('owed') ? 'owed' : 'no_date',
    no_fund: left.filter(p => !p.fund).map(p => p.name), people: list,
  }
}

/** One piece of work somebody is owed super on. `cents` = pay before tax; null = no pay rate on file. */
export interface AsideWork { staff_member_id: string | null; name: string; cents: number | null }
export interface SuperAside {
  /** Approved runs, not marked as sent. */ owed_cents: number
  /** Pay runs made and not approved yet. */ draft_cents: number
  /** Hours worked that are on no pay run. An estimate. */ worked_cents: number
  /** Shifts still to come this week. An estimate. */ rostered_cents: number
  total_cents: number
  /** Names whose hours have no pay rate: their super is not in the figures. */ unknown: string[]
}
/** `rateOf` is the person's super rate in percent. Each person's estimate is rounded up to a cent, so the total is never a cent short. */
export function superAside(owed: number, draft: number, worked: AsideWork[], rostered: AsideWork[], rateOf: (staffId: string | null) => number): SuperAside {
  const sum = (list: AsideWork[]) => {
    const by = new Map<string, { id: string | null; cents: number }>()
    for (const w of list) if (w.cents !== null) { const k = w.staff_member_id ?? w.name, x = by.get(k) ?? { id: w.staff_member_id, cents: 0 }; x.cents += w.cents; by.set(k, x) }
    return [...by.values()].reduce((t, x) => t + Math.ceil(x.cents * rateOf(x.id) / 100 - 1e-6), 0)
  }
  const w = sum(worked), r = sum(rostered)
  return { owed_cents: owed, draft_cents: draft, worked_cents: w, rostered_cents: r, total_cents: owed + draft + w + r, unknown: [...new Set([...worked, ...rostered].filter(x => x.cents === null).map(x => x.name))].sort() }
}
