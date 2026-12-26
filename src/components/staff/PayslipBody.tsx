/** TEAM-5 — the one pay slip layout, on a staff phone and on paper. Every figure is the pay run's own (payslip.ts); nothing here adds up or guesses. */
import type { ReactNode } from 'react'
import { useWords } from '@/components/staff-app/words'
import type { Payslip } from '@/lib/staff/payslip'

/** It is always drawn on white, so it brings its own ink: inside the dashboard the words around it are pale. */
const T = { ink: '#1F2A24', muted: '#55655C', line: '#DDE5DF' }
export const money = (c: number) => '$' + ((Number(c) || 0) / 100).toFixed(2)
const Row = ({ a, b, bold }: { a: ReactNode; b: string; bold?: boolean }) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '6px 0', fontSize: 15, fontWeight: bold ? 700 : 400, borderTop: '1px solid ' + T.line }}><span>{a}</span><span style={{ whiteSpace: 'nowrap' }}>{b}</span></div>
export default function PayslipBody({ p, fundNote }: { p: Payslip; /** What to say when the super fund is not on file; it differs for the person and their employer. */ fundNote: string }) {
  // TEAM-8 — in the staff app the app's own words follow the phone's language. The manager's page and the printed slip have none, so they stay English.
  const { w, known, lang } = useWords(), own = (x: string) => <bdi translate="no">{x}</bdi>, detail = (x: string) => { const m = lang === 'en' ? null : /^([\d.]+) h at (\S+)$/.exec(x); return m ? w('{n} hours at {rate}', { n: m[1], rate: m[2] }) : x }
  return <div style={{ color: T.ink }}>
    <p style={{ fontSize: 14.5, margin: '0 0 6px', lineHeight: 1.5 }}>{p.employer.name ? own(p.employer.name) : w('Employer name not recorded')}{p.employer.abn ? ` · ABN ${p.employer.abn}` : ` · ${w('ABN not recorded')}`}<br />{own(p.employee)}</p>
    {p.ordinary.hours > 0 && <Row a={w('{n} hours at {rate}', { n: p.ordinary.hours, rate: money(p.ordinary.rate_cents) })} b={money(p.ordinary.cents)} />}
    {p.penalties_cents > 0 && <Row a={w('Penalty rates, overtime and loadings')} b={money(p.penalties_cents)} />}
    {/* TEAM-7 — the same pay for the hours, split by type. It is the working of the lines above, not more money, so it sits apart from the amounts column. */}
    {(p.pay_lines ?? []).length > 0 && <div style={{ margin: '2px 0 8px', padding: '8px 10px', background: '#F4F7F5', borderRadius: 8 }}>
      <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 4px' }}>{w('How the hours were paid')}</p>
      {(p.pay_lines ?? []).map((l, i) => <div key={l.label + i} style={{ padding: '4px 0', borderTop: i ? '1px solid ' + T.line : 'none' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14.5 }}><span>{known(l.label)}{l.detail ? `: ${detail(l.detail)}` : ''}</span><span style={{ whiteSpace: 'nowrap' }}>{money(l.cents)}</span></div>
        <p style={{ fontSize: 14, color: T.muted, margin: '2px 0 0', lineHeight: 1.4 }}>{l.reason}</p>
      </div>)}
      <p style={{ fontSize: 14, color: T.muted, margin: '6px 0 0' }}>{w('These lines add up to the pay for the hours above. They are not extra pay.')}{lang === 'en' ? '' : ' ' + w('The reason under each line is in English: it is the wording the pay was worked out from.')}</p>
    </div>}
    {p.leave.map((l, i) => <Row key={l.label + i} a={w('{kind}, {n} hours', { kind: known(l.label), n: l.hours })} b={money(l.cents)} />)}
    {p.allowances.map((a, i) => a.loading_hours != null
      ? <div key={a.label + i} data-testid="slip-leave-loading" data-cents={a.cents}><Row a={w('{kind}, {n} hours', { kind: w('Annual leave loading'), n: a.loading_hours })} b={money(a.cents)} />{a.reason && <p style={{ fontSize: 14, color: T.muted, margin: '0 0 6px', lineHeight: 1.4 }}>{a.reason}</p>}</div>
      : <Row key={a.label + i} a={own(a.label)} b={money(a.cents)} />)}
    <Row a={w('Gross pay')} b={money(p.gross_cents)} bold />
    <Row a={w('Tax withheld')} b={'−' + money(p.tax_cents)} />
    {p.deductions.map((x, i) => <Row key={x.label + i} a={<>{own(x.label)}{x.paid_to ? <> ({w('paid to {who}', { who: x.paid_to })})</> : ''}</>} b={'−' + money(x.cents)} />)}
    {p.early_pay.map((x, i) => <Row key={x.label + i} a={known(x.label)} b={'−' + money(x.cents)} />)}
    <Row a={w('Net pay, to your bank')} b={money(p.net_cents)} bold />
    <Row a={p.super.fund ? w('Super, {n}% to {fund}', { n: p.super.rate, fund: p.super.fund }) : w('Super, {n}%', { n: p.super.rate })} b={money(p.super.cents)} />
    {!p.super.fund && p.super.cents > 0 && <p style={{ fontSize: 14, color: T.muted, margin: '6px 0 0', lineHeight: 1.45 }}>{fundNote}</p>}
    {p.casual_note && <p style={{ fontSize: 14, color: T.muted, margin: '6px 0 0' }}>{known(p.casual_note)}</p>}
    {p.ytd_gross_cents != null && <p style={{ fontSize: 14, color: T.muted, margin: '6px 0 0' }}>{w('Gross pay this financial year: {amount}', { amount: money(p.ytd_gross_cents) })}</p>}
  </div>
}
