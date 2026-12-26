/** TEAM-5 — the one pay slip layout, on a staff phone and on paper. Every figure is the pay run's own (payslip.ts); nothing here adds up or guesses. */
import type { Payslip } from '@/lib/staff/payslip'

const T = { muted: '#55655C', line: '#DDE5DF' }
export const money = (c: number) => '$' + ((Number(c) || 0) / 100).toFixed(2)
const Row = ({ a, b, bold }: { a: string; b: string; bold?: boolean }) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '6px 0', fontSize: 15, fontWeight: bold ? 700 : 400, borderTop: '1px solid ' + T.line }}><span>{a}</span><span style={{ whiteSpace: 'nowrap' }}>{b}</span></div>
export default function PayslipBody({ p, fundNote }: { p: Payslip; /** What to say when the super fund is not on file; it differs for the person and their employer. */ fundNote: string }) {
  return <>
    <p style={{ fontSize: 14.5, margin: '0 0 6px', lineHeight: 1.5 }}>{p.employer.name || 'Employer name not recorded'}{p.employer.abn ? ` · ABN ${p.employer.abn}` : ' · ABN not recorded'}<br />{p.employee}</p>
    {p.ordinary.hours > 0 && <Row a={`${p.ordinary.hours} hours at ${money(p.ordinary.rate_cents)}`} b={money(p.ordinary.cents)} />}
    {p.penalties_cents > 0 && <Row a="Penalty rates, overtime and loadings" b={money(p.penalties_cents)} />}
    {/* TEAM-7 — the same pay for the hours, split by type. It is the working of the lines above, not more money, so it sits apart from the amounts column. */}
    {(p.pay_lines ?? []).length > 0 && <div style={{ margin: '2px 0 8px', padding: '8px 10px', background: '#F4F7F5', borderRadius: 8 }}>
      <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 4px' }}>How the hours were paid</p>
      {(p.pay_lines ?? []).map((l, i) => <div key={l.label + i} style={{ padding: '4px 0', borderTop: i ? '1px solid ' + T.line : 'none' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14.5 }}><span>{l.label}{l.detail ? `: ${l.detail}` : ''}</span><span style={{ whiteSpace: 'nowrap' }}>{money(l.cents)}</span></div>
        <p style={{ fontSize: 14, color: T.muted, margin: '2px 0 0', lineHeight: 1.4 }}>{l.reason}</p>
      </div>)}
      <p style={{ fontSize: 14, color: T.muted, margin: '6px 0 0' }}>These lines add up to the pay for the hours above. They are not extra pay.</p>
    </div>}
    {p.leave.map((l, i) => <Row key={l.label + i} a={`${l.label}, ${l.hours} hours`} b={money(l.cents)} />)}
    {p.allowances.map((a, i) => <Row key={a.label + i} a={a.label} b={money(a.cents)} />)}
    <Row a="Gross pay" b={money(p.gross_cents)} bold />
    <Row a="Tax withheld" b={'−' + money(p.tax_cents)} />
    {p.deductions.map((x, i) => <Row key={x.label + i} a={`${x.label}${x.paid_to ? ` (paid to ${x.paid_to})` : ''}`} b={'−' + money(x.cents)} />)}
    {p.early_pay.map((x, i) => <Row key={x.label + i} a={x.label} b={'−' + money(x.cents)} />)}
    <Row a="Net pay, to your bank" b={money(p.net_cents)} bold />
    <Row a={`Super, ${p.super.rate}%${p.super.fund ? ` to ${p.super.fund}` : ''}`} b={money(p.super.cents)} />
    {!p.super.fund && p.super.cents > 0 && <p style={{ fontSize: 14, color: T.muted, margin: '6px 0 0', lineHeight: 1.45 }}>{fundNote}</p>}
    {p.casual_note && <p style={{ fontSize: 14, color: T.muted, margin: '6px 0 0' }}>{p.casual_note}</p>}
    {p.ytd_gross_cents != null && <p style={{ fontSize: 14, color: T.muted, margin: '6px 0 0' }}>Gross pay this financial year: {money(p.ytd_gross_cents)}.</p>}
  </>
}
