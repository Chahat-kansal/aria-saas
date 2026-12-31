/**
 * M15 PAYDAY-SUPER-1 — what super is owed for each pay, and the last day it can reach the funds. Pure. The amounts are the ones on the pay runs
 * (pay-extras.ts); nothing is worked out twice.
 *
 * ato.gov.au "Payment deadlines for Payday Super", read 27 Dec 2026: received by the fund within 7 business days after pay day; 20 for the first
 * contribution for a new employee. A later pay whose own date falls inside that longer time is due on the longer date too.
 */
import { addAtoBusinessDays } from '@/lib/au-public-holidays'
import { PAYDAY_SUPER, superDueDate } from './pay-extras'
import { paidOn } from './pay-paid-notes'

const LINE = /^Super sent on (\d{4}-\d{2}-\d{2})$/
const linesOf = (notes: unknown) => String(notes ?? '').split('\n')
export const superSentOn = (notes: unknown): string | null => linesOf(notes).map(l => l.match(LINE)?.[1]).filter((x): x is string => !!x).pop() ?? null
/** `on` null takes the mark off. Every other line of the notes stays. */
export const withSuperSent = (notes: unknown, on: string | null): string => [...linesOf(notes).filter(l => l && !LINE.test(l)), ...(on ? [`Super sent on ${on}`] : [])].join('\n')

export interface SuperRun { id: string; period_start: string; period_end: string; status: string; /** The venue's calendar date it was approved. */ approved_on: string | null; notes: string | null; line_items: unknown }
export interface SuperPay {
  run_id: string; period_start: string; period_end: string; pay_day: string; /** false = nobody has said the money went, so the day of approval stands in. */ paid_marked: boolean
  cents: number; people: number; due: string; sent_on: string | null
  state: 'sent' | 'sent_late' | 'late' | 'soon' | 'ok'; business_days_left: number
  /** New people whose first super can arrive later than everybody else's. */ later: Array<{ name: string; cents: number; due: string }>
}
type Line = { staff_member_id?: string | null; staff_name?: string; super_cents?: number }
const daysLeft = (today: string, due: string) => { let n = 0; if (today >= due) return 0; while (addAtoBusinessDays(today, n + 1) <= due) n++; return n }

/** One row a pay, newest first. `startOf` is each person's first day at work, where it is on file. Pays from before 1 July 2026 are left out: they were due quarterly. */
export function superPays(runs: SuperRun[], startOf: Record<string, string | null | undefined>, today: string): SuperPay[] {
  const pays = runs.filter(r => r.status === 'approved').map(r => ({ r, marked: paidOn(r.notes), day: paidOn(r.notes) ?? r.approved_on, lines: (Array.isArray(r.line_items) ? r.line_items as Line[] : []).filter(l => Number(l?.super_cents) > 0) }))
    .filter((p): p is typeof p & { day: string } => !!p.day && p.day >= PAYDAY_SUPER.from && p.lines.length > 0)
    .sort((a, b) => a.day.localeCompare(b.day) || a.r.period_start.localeCompare(b.r.period_start))
  const longUntil = new Map<string, string>(), seen = new Set<string>()
  return pays.map(({ r, marked, day, lines }): SuperPay => {
    const normal = superDueDate(day).due!, later: SuperPay['later'] = []
    for (const l of lines) {
      const id = l.staff_member_id; if (!id) continue
      const began = startOf[id]?.slice(0, 10)
      // New here = they started inside the dates of the first pay Aria has for them. Someone who was here before that is not new.
      if (!seen.has(id) && began && began >= r.period_start.slice(0, 10) && began <= day) longUntil.set(id, addAtoBusinessDays(day, PAYDAY_SUPER.new_employee_business_days))
      seen.add(id)
      const long = longUntil.get(id); if (long && normal < long) later.push({ name: String(l.staff_name ?? 'Someone'), cents: Number(l.super_cents), due: long })
    }
    const due = later.length === lines.length ? later.reduce((d, l) => (l.due < d ? l.due : d), later[0].due) : normal, sent = superSentOn(r.notes), left = daysLeft(today, due)
    return { run_id: r.id, period_start: r.period_start.slice(0, 10), period_end: r.period_end.slice(0, 10), pay_day: day, paid_marked: !!marked, cents: lines.reduce((s, l) => s + Number(l.super_cents), 0), people: lines.length, due, sent_on: sent,
      state: sent ? (sent > due ? 'sent_late' : 'sent') : today > due ? 'late' : left <= 3 ? 'soon' : 'ok', business_days_left: left, later: later.length === lines.length ? [] : later }
  }).reverse()
}
/** What has to be sent now: every pay not marked as sent. */
export function owing(pays: SuperPay[]): { cents: number; next: SuperPay | null; late: number } {
  const open = pays.filter(p => !p.sent_on)
  return { cents: open.reduce((s, p) => s + p.cents, 0), next: open.reduce<SuperPay | null>((a, p) => (!a || p.due < a.due ? p : a), null), late: open.filter(p => p.state === 'late').length }
}
