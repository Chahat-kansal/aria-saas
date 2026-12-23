'use client'
/**
 * TEAM-3 — a staff member's own pay slips, on their phone, as soon as a pay run is approved. Everything Fair Work asks a pay
 * slip to show is on it. Reads /api/staff/payslips/me, which returns only the signed-in person's own lines.
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { formatAuDate } from '@/lib/date-au'
import type { Payslip } from '@/lib/staff/payslip'

const T = { ink: '#1F2A24', muted: '#55655C', card: '#FFFFFF', line: '#DDE5DF', green: '#2D5240' }
const money = (c: number) => '$' + ((Number(c) || 0) / 100).toFixed(2)
const Row = ({ a, b, bold }: { a: string; b: string; bold?: boolean }) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '6px 0', fontSize: 15, fontWeight: bold ? 700 : 400, borderTop: '1px solid ' + T.line }}><span>{a}</span><span style={{ whiteSpace: 'nowrap' }}>{b}</span></div>

export default function MyPayslips() {
  const [list, setList] = useState<Payslip[] | null | 'failed'>(null), [open, setOpen] = useState<string | null>(null)
  useEffect(() => { fetch('/api/staff/payslips/me').then(async r => { if (!r.ok) throw new Error(); const j = await r.json() as { payslips: Payslip[] }; setList(j.payslips); setOpen(j.payslips[0]?.run_id ?? null) }).catch(() => setList('failed')) }, [])
  return (
    <div style={{ maxWidth: 560, margin: '0 auto', padding: '16px 14px 90px', color: T.ink, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <Link href="/staff/portal" style={{ color: T.muted, fontSize: 14.5, display: 'inline-block', padding: '10px 0' }}>← My shifts</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 10px' }}>My pay slips</h1>
      {list === 'failed' && <p>Your pay slips could not be loaded. Go back and try again.</p>}
      {!list && <div aria-busy="true" style={{ height: 120, borderRadius: 14, background: '#E9EFEB' }} />}
      {Array.isArray(list) && !list.length && <p style={{ fontSize: 15, color: T.muted, lineHeight: 1.5 }}>No pay slips yet. One appears here when your employer approves a pay run with you in it.</p>}
      {Array.isArray(list) && list.map(p => (
        <section key={p.run_id} style={{ background: T.card, border: '1px solid ' + T.line, borderRadius: 14, padding: 14, marginBottom: 12 }}>
          <button type="button" aria-expanded={open === p.run_id} onClick={() => setOpen(open === p.run_id ? null : p.run_id)} style={{ width: '100%', minHeight: 48, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: 'none', border: 'none', color: T.ink, fontFamily: 'inherit', fontSize: 15.5, cursor: 'pointer', textAlign: 'left', padding: 0 }}>
            <span><b>{formatAuDate(p.period.from)} to {formatAuDate(p.period.to)}</b><span style={{ display: 'block', color: T.muted, fontSize: 14 }}>{p.paid_on ? `Paid ${formatAuDate(p.paid_on)}` : 'Not paid yet'}</span></span>
            <b style={{ whiteSpace: 'nowrap' }}>{money(p.net_cents)}</b>
          </button>
          {open === p.run_id && <div style={{ marginTop: 8 }}>
            <p style={{ fontSize: 14.5, margin: '0 0 6px', lineHeight: 1.5 }}>{p.employer.name || 'Employer name not recorded'}{p.employer.abn ? ` · ABN ${p.employer.abn}` : ''}<br />{p.employee}</p>
            {p.ordinary.hours > 0 && <Row a={`${p.ordinary.hours} hours at ${money(p.ordinary.rate_cents)}`} b={money(p.ordinary.cents)} />}
            {p.penalties_cents > 0 && <Row a="Penalty rates, overtime and loadings" b={money(p.penalties_cents)} />}
            {p.leave.map(l => <Row key={l.label} a={`${l.label}, ${l.hours} hours`} b={money(l.cents)} />)}
            {p.allowances.map(a => <Row key={a.label} a={a.label} b={money(a.cents)} />)}
            <Row a="Gross pay" b={money(p.gross_cents)} bold />
            <Row a="Tax withheld" b={'−' + money(p.tax_cents)} />
            {p.deductions.map(x => <Row key={x.label} a={`${x.label}${x.paid_to ? ` (paid to ${x.paid_to})` : ''}`} b={'−' + money(x.cents)} />)}
            {p.early_pay.map(x => <Row key={x.label} a={x.label} b={'−' + money(x.cents)} />)}
            <Row a="Net pay, to your bank" b={money(p.net_cents)} bold />
            <Row a={`Super, ${p.super.rate}%${p.super.fund ? ` to ${p.super.fund}` : ''}`} b={money(p.super.cents)} />
            {!p.super.fund && p.super.cents > 0 && <p style={{ fontSize: 14, color: T.muted, margin: '6px 0 0', lineHeight: 1.45 }}>Your super fund is not on file. Give your fund details to your manager.</p>}
            {p.casual_note && <p style={{ fontSize: 14, color: T.muted, margin: '6px 0 0' }}>{p.casual_note}</p>}
            {p.ytd_gross_cents != null && <p style={{ fontSize: 14, color: T.muted, margin: '6px 0 0' }}>Gross pay this financial year: {money(p.ytd_gross_cents)}.</p>}
          </div>}
        </section>
      ))}
    </div>
  )
}
