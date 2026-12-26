/** TEAM-8 (bar 17) — a pay slip as a PDF on A4, drawn by report-pdf.ts from the same Payslip the phone shows. Every line it has is drawn; nothing is added up here. Pure. */
import { formatAuDate } from '@/lib/date-au'
import type { Result } from './report-builder'
import { reportPdf } from './report-pdf'
import { slipState, type LeaveLeft, type Payslip } from './payslip'

const money = (c: number) => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toFixed(2)
export function payslipRows(p: Payslip): Array<[string, string]> {
  return [
    ...(p.ordinary.hours > 0 ? [[`${p.ordinary.hours} hours at ${money(p.ordinary.rate_cents)}`, money(p.ordinary.cents)] as [string, string]] : []),
    ...(p.penalties_cents > 0 ? [['Penalty rates, overtime and loadings', money(p.penalties_cents)] as [string, string]] : []),
    ...p.leave.map(l => [`${l.label}, ${l.hours} hours`, money(l.cents)] as [string, string]), ...p.allowances.map(a => [a.label, money(a.cents)] as [string, string]),
    ['Gross pay', money(p.gross_cents)], ['Tax withheld', money(-p.tax_cents)],
    ...p.deductions.map(d => [`${d.label}${d.paid_to ? ` (paid to ${d.paid_to})` : ''}`, money(-d.cents)] as [string, string]), ...p.early_pay.map(e => [e.label, money(-e.cents)] as [string, string]),
    ['Net pay, to your bank', money(p.net_cents)], [`Super, ${p.super.rate}%${p.super.fund ? ` to ${p.super.fund}` : ' (fund not on file)'}`, money(p.super.cents)],
  ]
}
export function payslipPdf(p: Payslip, left: LeaveLeft | null): Buffer {
  const head: Array<[string, string]> = [['Employer', p.employer.name || 'Name not recorded'], ['ABN', p.employer.abn ?? 'Not recorded'], ['Employee', p.employee], ['Pay period', `${formatAuDate(p.period.from)} to ${formatAuDate(p.period.to)}`], ['Date of payment', p.paid_on ? formatAuDate(p.paid_on) : slipState(p)]]
  const result: Result = { columns: [{ id: 'what', label: 'Line', type: 'text' }, { id: 'amount', label: 'Detail', type: 'text' }], rows: [...head, ...payslipRows(p)].map(r => r.map(v => ({ v, unknown: 0 }))), totals: null, count: 0 }
  return reportPdf({
    title: 'Pay slip', upright: true, result, under: `${formatAuDate(p.period.from)} to ${formatAuDate(p.period.to)}`,
    notes: [
      ...(p.pay_lines.length ? ['How the hours were paid (part of the lines above, not extra pay):', ...p.pay_lines.map(l => `${l.label}${l.detail ? `: ${l.detail}` : ''}, ${money(l.cents)}. ${l.reason}`)] : []),
      ...p.allowances.flatMap(a => (a.loading_hours != null && a.reason ? [`Annual leave loading: ${a.reason}`] : [])),
      ...(p.casual_note ? [p.casual_note] : []), ...(p.ytd_gross_cents != null ? [`Gross pay this financial year: ${money(p.ytd_gross_cents)}.`] : []),
      left ? (left.rows.length ? `Leave left on ${formatAuDate(left.as_at)}: ${left.rows.map(r => `${r.days} days of ${r.label.toLowerCase()}`).join(', ')}.` : 'No leave balance is on record.') : 'The leave balance could not be read when this file was made.',
    ],
  })
}
