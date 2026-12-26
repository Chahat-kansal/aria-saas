/**
 * TEAM-3 — what a pay run adds once the hours are priced: allowances, paid leave, authorised deductions and early pay already
 * received. Pure. Tax and super come from pay-tax.ts only; the hourly pricing is award-pay.ts and is not touched here.
 *
 * FAIR WORK, read 23 Dec 2026 (fairwork.gov.au/pay-and-wages/deductions-and-related-issues/deducting-pay): an employer can
 * only deduct if "the employee agrees in writing and it's mainly for the employee's benefit" (or a law, order, award or
 * agreement allows it); the authorisation "can be withdrawn by the employee in writing at any time"; under 18, a parent or
 * guardian has to agree in writing. So a deduction with no authorisation on record, or a withdrawn one, is NOT taken, and the
 * line says so. Nothing ever takes a pay below zero: what cannot be taken stays owing and is said.
 * Paid leave is paid at the base rate (fairwork.gov.au/leave/annual-leave/payment-for-annual-leave); the extra payment an award adds on
 * annual leave (leave-loading.ts) is its own item beside it, never inside it.
 */
import { addDaysYmd } from '@/lib/date-au'
import { AU_STATES, isAuPublicHoliday } from '@/lib/au-public-holidays'
import { withholdingCents } from './pay-tax'
import type { LoadingItem } from './leave-loading'
import type { PayItem } from './person-hr'
import type { PayrollLineItem } from './payroll'

export interface LeaveToPay { leave_type: string; days: number; hours: number | null; rate_cents: number | null; why_not: string | null; /** TEAM-7 — which staff_leave row and which days of it this pays, kept on the pay line so no later run pays them again. */ leave_id?: string; dates?: string[]; /** TEAM-8 — annual leave only: the award's extra payment for these days. */ loading?: LoadingItem }
export interface EarlyOwed { id: string; cents: number; paid_on: string }
export interface PersonExtras { items: PayItem[]; leave: LeaveToPay[]; early: EarlyOwed[]; notes?: string[]; /** TEAM-7 job 9 — corrections to closed weeks. Only ones that add pay: the loader leaves out the rest with a note. */ corrections?: Array<{ id: string; label: string; cents: number }> }

export const PAID_LEAVE = new Set(['annual', 'sick', 'personal', 'compassionate'])
const money = (c: number) => '$' + (c / 100).toFixed(2)
const kindWords: Record<string, string> = { annual: 'Annual leave', sick: 'Sick and carer’s leave', personal: 'Sick and carer’s leave', compassionate: 'Compassionate leave' }

export function applyPayExtras(line: PayrollLineItem, x: PersonExtras): PayrollLineItem {
  const fixes = (x.corrections ?? []).filter(c => c.cents >= 0), fixCents = fixes.reduce((s, c) => s + c.cents, 0)
  if (!x.items.length && !x.leave.length && !x.early.length && !(x.notes ?? []).length && !fixes.length) return line
  const notes = [...(x.notes ?? [])], wages = line.wages_cents ?? line.gross_pay_cents
  const allowance_items = x.items.filter(i => i.kind === 'allowance').map(i => ({ label: i.label, cents: i.per === 'hour' ? Math.round(i.cents * line.hours_worked) : i.cents, super: i.super !== false, id: i.id, per: i.per })).filter(a => a.cents > 0)
  const leave_items: NonNullable<PayrollLineItem['leave_items']> = []
  for (const l of x.leave) {
    const name = kindWords[l.leave_type] ?? l.leave_type
    if (l.why_not || l.hours == null || !l.rate_cents) { notes.push(`${name} (${+l.days.toFixed(2)} ${l.days === 1 ? 'day' : 'days'}) was not paid here: ${l.why_not ?? 'the amount could not be worked out'}.`); continue }
    leave_items.push({ leave_type: l.leave_type, hours: +l.hours.toFixed(2), cents: Math.round(l.hours * l.rate_cents), ...(l.leave_id ? { leave_id: l.leave_id, dates: l.dates ?? [] } : {}) })
  }
  // Only with leave that is paid on this line, and only annual leave, whatever was handed in.
  const leave_loading_items = x.leave.flatMap(l => (l.loading && l.loading.cents > 0 && l.leave_type === 'annual' && !l.why_not && l.hours != null && l.rate_cents ? [l.loading] : []))
  // What is paid for leave is the leave and its loading, so the columns of a file still add up to the gross.
  const allow = allowance_items.reduce((s, a) => s + a.cents, 0), leavePay = leave_items.reduce((s, a) => s + a.cents, 0) + leave_loading_items.reduce((s, a) => s + a.cents, 0)
  const gross = wages + allow + leavePay + fixCents
  const superBase = wages + leavePay + fixCents + allowance_items.filter(a => a.super).reduce((s, a) => s + a.cents, 0)
  const tax = withholdingCents(gross, line.pay_frequency, line.tax_free_threshold)
  let net = Math.max(0, gross - tax)
  const deduction_items: NonNullable<PayrollLineItem['deduction_items']> = []
  for (const d of x.items.filter(i => i.kind === 'deduction')) {
    if (!d.authorised_on) { notes.push(`${d.label} (${money(d.cents)}) was not taken: there is no written authorisation from ${line.staff_name} on record.`); continue }
    if (d.withdrawn_on) { notes.push(`${d.label} was not taken: ${line.staff_name} withdrew the authorisation on ${d.withdrawn_on}.`); continue }
    const take = Math.min(d.cents, net)
    if (take < d.cents) notes.push(`${d.label}: ${money(take)} taken of ${money(d.cents)}, because a pay never goes below zero.`)
    if (take > 0) { deduction_items.push({ label: d.label, cents: take, paid_to: d.paid_to, id: d.id }); net -= take }
  }
  const early_pay: NonNullable<PayrollLineItem['early_pay']> = []
  for (const e of x.early) {
    const take = Math.min(e.cents, net)
    if (take < e.cents) notes.push(`Early pay from ${e.paid_on}: ${money(take)} comes off this pay and ${money(e.cents - take)} carries to the next, because a pay never goes below zero.`)
    if (take > 0) { early_pay.push({ id: e.id, cents: take, paid_on: e.paid_on }); net -= take }
  }
  const deductions = deduction_items.reduce((s, d) => s + d.cents, 0), early = early_pay.reduce((s, e) => s + e.cents, 0)
  return {
    ...line, wages_cents: wages, gross_pay_cents: gross, allowances_cents: allow, tax_withheld_cents: tax,
    super_cents: Math.round(superBase * line.superannuation_rate / 100), net_pay_cents: net,
    ytd_gross_cents: line.ytd_gross_cents + (gross - line.gross_pay_cents),
    ...(allowance_items.length ? { allowance_items } : {}), ...(leave_items.length ? { leave_items, leave_pay_cents: leavePay } : {}), ...(leave_loading_items.length ? { leave_loading_items } : {}),
    ...(deduction_items.length ? { deduction_items, deductions_cents: deductions } : {}), ...(early_pay.length ? { early_pay, early_pay_cents: early } : {}),
    ...(fixes.length ? { correction_items: fixes.map(c => ({ id: c.id, label: c.label, cents: c.cents })) } : {}),
    ...(notes.length ? { pay_notes: notes } : {}),
  }
}

/**
 * PAYDAY SUPER, read again 26 Dec 2026 on ato.gov.au and legislation.gov.au (M15; addresses in docs/aria/RUN-M15.md).
 * From 1 July 2026 the FUND must have the money, with what it needs to credit it, by the end of the 7th business day after pay day
 * (pay day is day 0). A business day is not a Saturday, a Sunday, or a public holiday for the whole of ANY state, the ACT or the NT, so
 * a Victorian holiday moves the date for a shop in Perth. Part-day and part-state holidays do not. The first payment to a new
 * employee's fund has 20 business days, and a later pay's date is not earlier than that one (longerFor in pay-super.ts).
 * Where the holiday table cannot say, the day is counted as a business day: the date shown is then never later than the real one,
 * and `holidays_unknown` says so. NOT worked out: pay outside the usual cycle, and the ATO's exceptional circumstances.
 */
export const PAYDAY_SUPER = { from: '2026-07-01', business_days: 7, first_business_days: 20, source: 'https://www.ato.gov.au/businesses-and-organisations/super-for-employers/payday-super/payday-super-resources/paying-super-for-your-employees', late_source: 'https://www.ato.gov.au/businesses-and-organisations/super-for-employers/missed-or-late-payday-super-payments/what-happens-if-you-dont-pay-super-correctly', read_on: '2026-12-26' } as const
/** true / false, or null when a state's holidays for that day are not known yet. */
export function isSuperBusinessDay(ymd: string): boolean | null {
  const day = new Date(ymd + 'T12:00:00Z').getUTCDay()
  if (day === 0 || day === 6) return false
  const states = AU_STATES.map(s => isAuPublicHoliday(ymd, s))
  return states.includes(true) ? false : states.includes(null) ? null : true
}
export type SuperDue = { due: string; rule: 'payday_super'; holidays_unknown?: true } | { due: null; rule: 'quarterly'; note: string }
export function superDueDate(payDay: string, days: number = PAYDAY_SUPER.business_days): SuperDue {
  if (payDay < PAYDAY_SUPER.from) return { due: null, rule: 'quarterly', note: 'This pay day is before Payday Super began on 1 July 2026, when super was due quarterly. Ask your accountant for the date.' }
  let d = payDay, left = days, unknown = false
  while (left > 0) { d = addDaysYmd(d, 1); const b = isSuperBusinessDay(d); if (b === null) unknown = true; if (b !== false) left-- }
  return { due: d, rule: 'payday_super', ...(unknown ? { holidays_unknown: true as const } : {}) }
}

/**
 * Final pay, as far as Aria can say it. Unused annual leave is paid out at the base rate (fairwork.gov.au, final pay); sick
 * and carer's leave is not. Notice, redundancy, leave loading, long service leave and the tax on a termination payment are
 * NOT worked out: each is listed so the owner takes it to their accountant.
 */
export function finalPayEstimate(p: { name: string; annual_days: number | null; day_hours: number | null; rate_cents: number | null; early_pay_owing_cents: number }): { leave_cents: number | null; lines: string[]; check: string[] } {
  const lines: string[] = [], check = ['Notice, or pay instead of notice', 'Redundancy pay, if the job is ending', 'Leave loading, if your award or agreement pays it', 'Long service leave (state law)', 'Tax on a termination payment: it is not taxed like ordinary pay']
  let leave: number | null = null
  if (p.annual_days == null) lines.push('Unused annual leave: unknown, because no leave balance is set.')
  else if (p.day_hours == null || !p.rate_cents) lines.push(`Unused annual leave: ${Math.max(0, p.annual_days)} days, but the dollars are unknown because ${p.day_hours == null ? 'their usual day length is not set' : 'no pay rate is on file'}.`)
  else { const hours = Math.ceil(Math.max(0, p.annual_days) * p.day_hours * 100 - 1e-6) / 100; leave = Math.ceil(hours * p.rate_cents - 1e-6); lines.push(`Unused annual leave: ${Math.max(0, p.annual_days)} days = ${hours} hours at ${money(p.rate_cents)} = ${money(leave)}, before tax.`) }
  lines.push('Sick and carer’s leave is not paid out.')
  if (p.early_pay_owing_cents > 0) lines.push(`${p.name} has ${money(p.early_pay_owing_cents)} of early pay not yet taken off a pay. Aria will not take it from a final pay by itself: agree it with them.`)
  return { leave_cents: leave, lines, check }
}
