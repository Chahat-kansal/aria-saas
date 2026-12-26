/**
 * TEAM-3 — the files a pay run can hand to other software. Pure: rows in, text out.
 *
 * WHAT IS VERIFIED AND WHAT IS NOT (23 Dec 2026). The ATO's page on reporting amounts under STP Phase 2 was read: amounts are
 * reported by payment type rather than one gross figure. The ATO's code lists (payment type, paid-leave type, employment
 * basis, tax treatment) could NOT be opened today, so this file names each amount in words and carries NO ATO codes. Lodging
 * software assigns them. The MYOB and Employment Hero column layouts were not confirmed against those vendors' import pages
 * either: both are plain per-person summaries, and each program asks you to match columns when you import.
 * A tax file number is never written into any file: only whether one is on record.
 */
import type { PayrollLineItem } from './payroll'
import { superForRun, superKeys } from './pay-super'

export interface FilePerson { staff_member_id: string; employment_type: string | null; date_of_birth: string | null; start_date: string | null; tfn_on_file: boolean; fund: { name: string; usi: string | null; member_number: string | null } | null }
export interface FileRun { id: string; period_start: string; period_end: string; paid_on: string | null; /** M15 — the day somebody marked it as paid. Super is counted from this day when there is one. */ marked_paid_on?: string | null; notes?: string | null }
const d = (c: number | undefined | null) => ((Number(c) || 0) / 100).toFixed(2)
const csv = (rows: Array<Array<string | number | null>>) => rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
// Corrections to earlier weeks are wages paid late, so they are in the wages figure and the columns still add up to the gross.
const fixesOf = (l: PayrollLineItem) => (l.correction_items ?? []).reduce((s, c) => s + c.cents, 0)
const wagesOf = (l: PayrollLineItem) => l.wages_cents != null ? l.wages_cents + fixesOf(l) : l.gross_pay_cents - (l.allowances_cents || 0) - (l.leave_pay_cents || 0)

/** STP Phase 2 DATA for one pay event: every amount split out and named. Not a lodgement, and not the ATO's message format. */
export function stpData(run: FileRun, lines: PayrollLineItem[], employer: { name: string | null; abn: string | null }, people: Record<string, FilePerson>) {
  return {
    format: 'aria-stp-phase-2-data', version: 1, ato_codes_included: false,
    notes: [
      'Each amount is named in words. The ATO payment-type, paid-leave, employment-basis and tax-treatment codes are not included: your lodging software assigns them.',
      'Overtime is inside "wages" and is not separated: Aria prices each hour once at the award rate for that hour. Separate it before lodging if any was worked.',
      'Tax file numbers are not in this file.',
    ],
    payer: { name: employer.name ?? null, abn: employer.abn ?? null },
    pay_event: { run_id: run.id, period_start: run.period_start, period_end: run.period_end, pay_day: run.paid_on },
    payees: lines.map(l => {
      const p = l.staff_member_id ? people[l.staff_member_id] : undefined
      return {
        name: l.staff_name, staff_member_id: l.staff_member_id, employment_basis: p?.employment_type ?? (l.employment_type === 'unknown' ? null : l.employment_type), start_date: p?.start_date ?? null,
        tfn_on_file: p ? p.tfn_on_file : null, tax_free_threshold_claimed: l.tax_free_threshold,
        gross: d(l.gross_pay_cents), wages_including_penalties_and_loadings: d(wagesOf(l)),
        paid_leave: (l.leave_items ?? []).map(x => ({ kind: x.leave_type, hours: x.hours, amount: d(x.cents) })),
        annual_leave_loading: (l.leave_loading_items ?? []).map(x => ({ hours: x.hours, amount: d(x.cents) })),
        allowances: (l.allowance_items ?? []).map(x => ({ label: x.label, amount: d(x.cents) })),
        payg_withheld: d(l.tax_withheld_cents), super_guarantee: d(l.super_cents), super_rate_pct: l.superannuation_rate,
        after_tax_deductions: (l.deduction_items ?? []).map(x => ({ label: x.label, amount: d(x.cents), paid_to: x.paid_to })),
        early_pay_already_received: (l.early_pay ?? []).map(x => ({ paid_on: x.paid_on, amount: d(x.cents) })),
        net_paid: d(l.net_pay_cents), ytd_gross: d(l.ytd_gross_cents),
      }
    }),
    totals: { gross: d(lines.reduce((s, l) => s + l.gross_pay_cents, 0)), payg_withheld: d(lines.reduce((s, l) => s + l.tax_withheld_cents, 0)), super_guarantee: d(lines.reduce((s, l) => s + l.super_cents, 0)) },
  }
}

/** What a super clearing house or fund needs for each contribution, with the Payday Super date it has to arrive by. */
export function superCsv(run: FileRun, lines: PayrollLineItem[], employer: { name: string | null; abn: string | null }, people: Record<string, FilePerson>, /** pay-super-load.ts longerDates. */ longer?: Record<string, string>): string {
  // The day each fund must have it, and whether it is marked as sent: the same answer as the pay run page (pay-super.ts).
  const by = superForRun(run, lines, people, run.period_end, longer), keys = superKeys(lines)
  const rows: Array<Array<string | number | null>> = [['Employer ABN', 'Employer name', 'Employee name', 'Date of birth', 'Fund name', 'Fund USI', 'Member number', 'Period start', 'Period end', 'Pay day', 'Super guarantee amount', 'Must reach the fund by', 'Problem', 'Marked as sent on']]
  for (const [i, l] of lines.entries()) {
    const s = by?.people.find(x => x.key === keys[i])
    const p = l.staff_member_id ? people[l.staff_member_id] : undefined
    rows.push([employer.abn, employer.name, l.staff_name, p?.date_of_birth ?? '', p?.fund?.name ?? '', p?.fund?.usi ?? '', p?.fund?.member_number ?? '', run.period_start, run.period_end, run.marked_paid_on ?? run.paid_on ?? '', d(l.super_cents), s?.due ?? '', !p?.fund ? 'No super fund recorded' : !p.fund.usi ? 'Fund USI not recorded' : !p.fund.member_number ? 'Member number not recorded' : '', s?.sent_on ?? ''])
  }
  return csv(rows)
}

export type SummaryFormat = 'myob' | 'employment_hero'
const HEAD: Record<SummaryFormat, string[]> = {
  myob: ['Emp. Co./Last Name', 'Emp. First Name', 'Pay Period Start', 'Pay Period End', 'Hours', 'Base Hourly', 'Wages', 'Allowances', 'Leave Pay', 'PAYG Withholding', 'Deductions', 'Net Pay', 'Superannuation Guarantee'],
  employment_hero: ['Employee Name', 'Period Start', 'Period End', 'Units (Hours)', 'Rate', 'Gross Earnings', 'Allowances', 'Leave', 'PAYG', 'Post-Tax Deductions', 'Net', 'Super (SG)'],
}
export function summaryCsv(format: SummaryFormat, run: FileRun, lines: PayrollLineItem[]): string {
  const rows: Array<Array<string | number | null>> = [HEAD[format]]
  for (const l of lines) {
    const dedn = d((l.deductions_cents || 0) + (l.early_pay_cents || 0)), parts = l.staff_name.trim().split(/\s+/), last = parts.length > 1 ? parts.slice(-1)[0] : l.staff_name, first = parts.slice(0, -1).join(' ')
    const tail = [l.hours_worked.toFixed(2), d(l.hourly_rate_cents), d(wagesOf(l)), d(l.allowances_cents), d(l.leave_pay_cents), d(l.tax_withheld_cents), dedn, d(l.net_pay_cents), d(l.super_cents)]
    rows.push(format === 'myob' ? [last, first, run.period_start, run.period_end, ...tail] : [l.staff_name, run.period_start, run.period_end, ...tail])
  }
  return csv(rows)
}
