/**
 * TEAM-3 — a pay slip with everything Fair Work asks for, and a list of anything that is missing. Pure.
 *
 * READ ON fairwork.gov.au/pay-and-wages/paying-wages/pay-slips, 23 Dec 2026: a pay slip must be given "within 1 working day
 * of pay day, even if an employee is on leave", in electronic form or hard copy, and must show: employer's and employee's
 * names; the employer's ABN; the pay period and the date of payment; gross and net pay; for an hourly employee the ordinary
 * hourly rate, the hours at that rate and the amount at that rate; loadings, allowances, bonuses, penalty rates and other
 * separable entitlements; each deduction with its amount and where it was paid; and super contributions with the fund's name.
 * READ AGAIN 26 Dec 2026, same page: a pay slip must not mention paid family and domestic violence leave, taken or left. The amount goes in as
 * ordinary hours of work, unless the person asks for it to be called another kind of leave. Showing other leave balances is best practice.
 */
import { LOADING_LABEL } from './leave-loading'
import type { PayrollLineItem } from './payroll'
import { payLineWords } from './payroll-lines'

export interface Payslip {
  run_id: string; staff_member_id: string | null
  employer: { name: string; abn: string | null }
  employee: string
  period: { from: string; to: string }
  /** The date of payment, once somebody has said the money went (pay-paid.ts). null = not marked as paid. TEAM-8: it was the day of approval. */
  paid_on: string | null
  /** The day the pay run was approved. null = still a draft. */
  approved_on?: string | null
  approved?: boolean
  gross_cents: number; net_cents: number; tax_cents: number
  ordinary: { rate_cents: number; hours: number; cents: number }
  /** Penalty rates, overtime, loadings and award top-ups: everything paid for the hours beyond rate × hours. */
  penalties_cents: number
  casual_note: string | null
  /**
   * TEAM-7 (bar 24) — the pay for the hours split by type, as the pay run saved it: the same dollars as `ordinary` plus
   * `penalties_cents`, shown another way, so it is never added to them. Empty for a run made before the split was kept.
   */
  pay_lines: Array<{ label: string; detail: string; cents: number; reason: string }>
  /** Allowances, corrections, and the loading on annual leave (`loading_hours` is set on that one). Each is money on top of the lines before it. */
  allowances: Array<{ label: string; cents: number; loading_hours?: number; reason?: string }>
  leave: Array<{ label: string; hours: number; cents: number }>
  deductions: Array<{ label: string; cents: number; paid_to: string | null }>
  early_pay: Array<{ label: string; cents: number }>
  super: { cents: number; rate: number; fund: string | null }
  ytd_gross_cents: number | null
  /** Required items that are not on record, in words. Empty = complete. */
  missing: string[]
  notes: string[]
}

const LEAVE: Record<string, string> = { annual: 'Annual leave', sick: 'Sick and carer’s leave', personal: 'Sick and carer’s leave', compassionate: 'Compassionate leave' }
/** Never named on a pay slip, whatever it was saved as. */
export const PRIVATE = /family|domestic|violence|fdv/i
/** What a person has left, for the foot of the slip. null = it could not be read. */
export interface LeaveLeft { as_at: string; rows: Array<{ leave_type: string; label: string; days: number }> }
/** "Paid" is only ever said of money somebody has marked as gone. */
export const slipState = (p: Pick<Payslip, 'paid_on' | 'approved'>): string => (p.paid_on ? `Paid ${au(p.paid_on)}` : p.approved ? 'Approved, not marked as paid yet' : 'Draft, not approved, so nobody has been paid')
export const LEAVE_LABEL: Record<string, string> = { annual: 'Annual leave', sick: 'Sick and carer’s leave', personal: 'Sick and carer’s leave', compassionate: 'Compassionate leave', long_service: 'Long service leave' }
const au = (ymd: string) => ymd.split('-').reverse().join('/')

export function buildPayslip(run: { id: string; period_start: string; period_end: string; status: string; /** The date of payment, or null. */ paid_on: string | null; approved_on?: string | null }, line: PayrollLineItem, employer: { name: string | null; abn: string | null }, fund: string | null): Payslip {
  const wages = line.wages_cents ?? line.gross_pay_cents - (line.allowances_cents || 0) - (line.leave_pay_cents || 0)
  const leaveItems = (line.leave_items ?? []).filter(l => !PRIVATE.test(l.leave_type)), hidden = (line.leave_items ?? []).filter(l => PRIVATE.test(l.leave_type)), hiddenCents = hidden.reduce((t, l) => t + l.cents, 0), hiddenHours = hidden.reduce((t, l) => t + l.hours, 0)
  // Each shift is rounded to its own cent, so rate x total hours can miss the pay by a cent or two. That is not a penalty rate: a penalty is only
  // said where the split says one, or, for a run saved before the split was kept, where the difference is more than that rounding.
  const plain = Math.min(wages, Math.round(line.hours_worked * line.hourly_rate_cents)), over = wages - plain
  const onlyOrdinary = (line.pay_lines ?? []).length ? (line.pay_lines ?? []).every(l => l.type === 'ordinary') : over <= Math.max(1, (line.timesheet_ids ?? []).length)
  const ordinary = onlyOrdinary ? wages : plain
  const missing: string[] = []
  if (!String(employer.name ?? '').trim()) missing.push('The business name is not recorded.')
  if (!String(employer.abn ?? '').trim()) missing.push('The business ABN is not recorded (Settings → Business Profile).')
  if (!run.paid_on) missing.push(run.status === 'approved' ? 'This pay is not marked as paid yet, so there is no payment date.' : 'This pay run is not approved yet, so there is no payment date.')
  if (!fund && line.super_cents > 0) missing.push(`${line.staff_name}’s super fund is not recorded. A pay slip must name it (a new employee’s first slips can leave it off for 14 days).`)
  if (line.hours_worked > 0 && !(line.hourly_rate_cents > 0)) missing.push(`${line.staff_name} has no hourly rate on file.`)
  return {
    run_id: run.id, staff_member_id: line.staff_member_id, employer: { name: String(employer.name ?? '').trim(), abn: String(employer.abn ?? '').trim() || null }, employee: line.staff_name,
    period: { from: run.period_start, to: run.period_end }, paid_on: run.paid_on, approved_on: run.approved_on ?? null, approved: run.status === 'approved',
    gross_cents: line.gross_pay_cents, net_cents: line.net_pay_cents, tax_cents: line.tax_withheld_cents,
    ordinary: { rate_cents: line.hourly_rate_cents, hours: +(line.hours_worked + hiddenHours).toFixed(2), cents: ordinary + hiddenCents }, penalties_cents: Math.max(0, wages - ordinary),
    casual_note: line.employment_type === 'casual' ? 'The hourly rate includes casual loading.' : null,
    pay_lines: (line.pay_lines ?? []).map(l => ({ label: l.label, detail: payLineWords(l), cents: l.cents, reason: l.reason })),
    // A correction to an earlier week is its own line, so the slip still adds up to the gross.
    allowances: [...(line.leave_loading_items ?? []).filter(l => l.cents > 0).map(l => ({ label: `${LOADING_LABEL}, ${l.hours} hours`, cents: l.cents, loading_hours: l.hours, reason: l.reason })), ...(line.allowance_items ?? []).map(a => ({ label: a.label, cents: a.cents })), ...(line.correction_items ?? []).map(c => ({ label: c.label, cents: c.cents }))],
    leave: leaveItems.map(l => ({ label: LEAVE[l.leave_type] ?? 'Other leave', hours: l.hours, cents: l.cents })),
    deductions: (line.deduction_items ?? []).map(d => ({ label: d.label, cents: d.cents, paid_to: d.paid_to })),
    early_pay: (line.early_pay ?? []).map(e => ({ label: `Early pay you already received on ${au(e.paid_on)}`, cents: e.cents })),
    super: { cents: line.super_cents, rate: line.superannuation_rate, fund },
    ytd_gross_cents: Number.isFinite(line.ytd_gross_cents) ? line.ytd_gross_cents : null,
    missing, notes: [],
  }
}
