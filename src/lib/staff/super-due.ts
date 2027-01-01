/**
 * M15 PAYDAY-SUPER-1 — what super is owed for each pay, and the last day it can reach the funds. Pure. The amounts are the ones on the pay runs
 * (pay-extras.ts); nothing is worked out twice.
 *
 * ato.gov.au "Payment deadlines for Payday Super", read 27 Dec 2026: received by the fund within 7 business days after pay day; 20 for the first
 * contribution for a new employee. A later pay whose own date falls inside that longer time is due on the longer date too.
 */
import { addAtoBusinessDays, atoHolidaysUnknown } from '@/lib/au-public-holidays'
import { PAYDAY_SUPER, superDueDate } from './pay-extras'
import { paidOn } from './pay-paid-notes'

const LINE = /^Super sent on (\d{4}-\d{2}-\d{2})$/
const linesOf = (notes: unknown) => String(notes ?? '').split('\n')
export const superSentOn = (notes: unknown): string | null => linesOf(notes).map(l => l.match(LINE)?.[1]).filter((x): x is string => !!x).pop() ?? null
/** `on` null takes the mark off. Every other line of the notes stays. */
export const withSuperSent = (notes: unknown, on: string | null): string => [...linesOf(notes).filter(l => l && !LINE.test(l) && !PART.test(l)), ...(on ? [`Super sent on ${on}`] : [])].join('\n')

/**
 * M15B — marks for some people only: "Super sent on 2026-12-22 for: Kit Lane; Mia Tran". The plain line above still means everybody, and code that knows
 * only the plain line reads a part-sent pay as not sent. Two people with one name are told apart by the order of the lines, which an approved run keeps.
 */
const PART = /^Super sent on (\d{4}-\d{2}-\d{2}) for: (.+)$/
export function superKeys(lines: Array<{ staff_name?: string | null }>): string[] {
  const seen = new Map<string, number>()
  return lines.map(l => { const n = String(l?.staff_name ?? '').replace(/[;\n]+/g, ' ').replace(/\s+/g, ' ').trim() || 'No name', k = (seen.get(n) ?? 0) + 1; seen.set(n, k); return k > 1 ? `${n} (${k})` : n })
}
/** Who is marked, and the day. `keys` = everybody with super on the pay. */
export function sentPeople(notes: unknown, keys: string[]): Map<string, string> {
  const all = superSentOn(notes), own = new Map(linesOf(notes).flatMap(l => { const m = l.match(PART); return m ? m[2].split('; ').map((n): [string, string] => [n, m[1]]) : [] }))
  return new Map(keys.flatMap((k): Array<[string, string]> => { const d = own.get(k) ?? all; return d ? [[k, d]] : [] }))
}
/** The notes with these people marked as sent on that day, or with their mark taken off (`on` null). Everybody marked = the plain line, plus a line for anyone sent on another day. */
export function withPeopleSent(notes: unknown, keys: string[], chosen: string[], on: string | null): string {
  const marks = sentPeople(notes, keys); for (const k of chosen) { if (on) marks.set(k, on); else marks.delete(k) }
  const whole = keys.length > 0 && keys.every(k => marks.has(k)) ? [...marks.values()].sort().pop()! : null, days = new Map<string, string[]>()
  for (const [k, d] of marks) if (d !== whole) days.set(d, [...(days.get(d) ?? []), k])
  return [withSuperSent(notes, whole), ...[...days].sort().map(([d, k]) => `Super sent on ${d} for: ${k.join('; ')}`)].filter(Boolean).join('\n')
}

export interface SuperRun { id: string; period_start: string; period_end: string; status: string; /** The venue's calendar date it was approved. */ approved_on: string | null; notes: string | null; line_items: unknown }
export interface SuperPay {
  run_id: string; period_start: string; period_end: string; pay_day: string; /** false = nobody has said the money went, so the day of approval stands in. */ paid_marked: boolean
  cents: number; people: number; due: string; sent_on: string | null
  state: 'sent' | 'sent_late' | 'late' | 'soon' | 'ok'; business_days_left: number
  /** New people whose first super can arrive later than everybody else's. */ later: Array<{ name: string; cents: number; due: string }>
  /** M15B — what is still to send, everybody on the pay, who of the unsent has no fund on file, and whether a state's holidays are still to be published. */
  unsent_cents: number; who: SuperWho[]; no_fund: string[]; holidays_unknown: boolean
}
export interface SuperWho { /** From superKeys. */ key: string; staff_member_id: string | null; name: string; cents: number; /** null = none on file. */ fund: string | null; due: string; sent_on: string | null }
type Line = { staff_member_id?: string | null; staff_name?: string; super_cents?: number }
/** The lines that carry super, each with the name its mark is kept under. */
export function superLines(items: unknown): Array<Line & { key: string }> {
  const all = Array.isArray(items) ? items as Line[] : [], keys = superKeys(all)
  return all.map((l, i) => ({ ...l, key: keys[i] })).filter(l => Number(l.super_cents) > 0)
}
const daysLeft = (today: string, due: string) => { let n = 0; if (today >= due) return 0; while (addAtoBusinessDays(today, n + 1) <= due) n++; return n }

/** One row a pay, newest first. `startOf` is each person's first day at work, where it is on file. Pays from before 1 July 2026 are left out: they were due quarterly. */
export function superPays(runs: SuperRun[], startOf: Record<string, string | null | undefined>, today: string, funds: Record<string, string | null> = {}): SuperPay[] {
  const pays = runs.filter(r => r.status === 'approved').map(r => ({ r, marked: paidOn(r.notes), day: paidOn(r.notes) ?? r.approved_on, lines: superLines(r.line_items) }))
    .filter((p): p is typeof p & { day: string } => !!p.day && p.day >= PAYDAY_SUPER.from && p.lines.length > 0)
    .sort((a, b) => a.day.localeCompare(b.day) || a.r.period_start.localeCompare(b.r.period_start))
  const longUntil = new Map<string, string>(), seen = new Set<string>()
  return pays.map(({ r, marked, day, lines }): SuperPay => {
    const normal = superDueDate(day).due!, marks = sentPeople(r.notes, lines.map(l => l.key)), who: SuperWho[] = []
    for (const l of lines) {
      const id = l.staff_member_id ?? null, row: SuperWho = { key: l.key, staff_member_id: id, name: String(l.staff_name ?? 'Someone'), cents: Number(l.super_cents), fund: (id && funds[id]) || null, due: normal, sent_on: marks.get(l.key) ?? null }
      who.push(row); if (!id) continue
      const began = startOf[id]?.slice(0, 10)
      // New here = they started inside the dates of the first pay Aria has for them. Someone who was here before that is not new.
      if (!seen.has(id) && began && began >= r.period_start.slice(0, 10) && began <= day) longUntil.set(id, addAtoBusinessDays(day, PAYDAY_SUPER.new_employee_business_days))
      seen.add(id)
      const long = longUntil.get(id); if (long && normal < long) row.due = long
    }
    // Somebody already marked no longer sets the date: it is the earliest one among the people still to send.
    const open = who.filter(w => !w.sent_on), left_of = open.length ? open : who, due = left_of.map(w => w.due).sort()[0]
    const sent = open.length ? null : who.map(w => w.sent_on!).sort().pop()!, left = daysLeft(today, due)
    return { run_id: r.id, period_start: r.period_start.slice(0, 10), period_end: r.period_end.slice(0, 10), pay_day: day, paid_marked: !!marked, cents: lines.reduce((s, l) => s + Number(l.super_cents), 0), people: lines.length, due, sent_on: sent,
      state: sent ? (who.some(w => w.sent_on! > w.due) ? 'sent_late' : 'sent') : today > due ? 'late' : left <= 3 ? 'soon' : 'ok', business_days_left: left, later: left_of.filter(w => w.due > due).map(w => ({ name: w.name, cents: w.cents, due: w.due })),
      unsent_cents: open.reduce((s, w) => s + w.cents, 0), who, no_fund: open.filter(w => !w.fund).map(w => w.name), holidays_unknown: atoHolidaysUnknown(day, due) }
  }).reverse()
}
/** What has to be sent now: every pay not marked as sent. */
export function owing(pays: SuperPay[]): { cents: number; next: SuperPay | null; late: number } {
  const open = pays.filter(p => !p.sent_on)
  return { cents: open.reduce((s, p) => s + p.unsent_cents, 0), next: open.reduce<SuperPay | null>((a, p) => (!a || p.due < a.due ? p : a), null), late: open.filter(p => p.state === 'late').length }
}

/** M15B — one piece of work somebody will be owed super on. `cents` = pay before tax; null = no pay rate on file. */
export interface AsideWork { staff_member_id: string | null; name: string; cents: number | null }
export interface SuperAside {
  /** Approved pays, not marked as sent. */ owed_cents: number
  /** Pay runs made and not approved yet. */ draft_cents: number
  /** Hours worked that are on no pay run. An estimate. */ worked_cents: number
  /** Shifts still to come this week. An estimate. */ rostered_cents: number
  total_cents: number
  /** Whose hours have no pay rate: their super is not in the figures. */ unknown: string[]
}
/** `rateOf` is the person's own super rate in percent. Each person's estimate is rounded up to a cent, so the total is never a cent short. */
export function superAside(owed: number, draft: number, worked: AsideWork[], rostered: AsideWork[], rateOf: (staffId: string | null) => number): SuperAside {
  const sum = (list: AsideWork[]) => {
    const by = new Map<string, { id: string | null; cents: number }>()
    for (const w of list) if (w.cents !== null) { const k = w.staff_member_id ?? w.name, x = by.get(k) ?? { id: w.staff_member_id, cents: 0 }; x.cents += w.cents; by.set(k, x) }
    return [...by.values()].reduce((t, x) => t + Math.ceil(x.cents * rateOf(x.id) / 100 - 1e-6), 0)
  }
  const w = sum(worked), r = sum(rostered)
  return { owed_cents: owed, draft_cents: draft, worked_cents: w, rostered_cents: r, total_cents: owed + draft + w + r, unknown: [...new Set([...worked, ...rostered].filter(x => x.cents === null).map(x => x.name))].sort() }
}
