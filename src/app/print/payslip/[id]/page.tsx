'use client'
/**
 * TEAM-5 — a pay run's pay slips, ready to print, one to a page. They used to go through /api/documents/generate, where a language model wrote the
 * slip when there was no template (or on "Redesign with AI"), and the template guessed the year's tax from one week. Now every figure is the pay
 * run's, read on the server for whoever may run pay.
 */
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { formatAuDate } from '@/lib/date-au'
import { slipState, type Payslip } from '@/lib/staff/payslip'
import { useReader } from '@/lib/query/use-read'
import PayslipBody from '@/components/staff/PayslipBody'

interface Data { run: { status: string }; payslips: Payslip[]; missing: string[] }
const btn = { minHeight: 44, padding: '0 18px', borderRadius: 10, border: '1px solid #2D5240', background: '#fff', color: '#2D5240', fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' } as const
export default function PrintPayslips() {
  const id = String(useParams()?.id ?? ''), read = useReader(), [d, setD] = useState<Data | null>(null), [err, setErr] = useState('')
  useEffect(() => { read<Data>(`/api/staff/payroll/${encodeURIComponent(id)}/payslips`, { what: 'these pay slips', quiet: true }).then(setD).catch((e: Error & { status?: number }) => setErr(e.status === 404 ? 'That pay run was not found.' : e.status === 401 || e.status === 403 ? 'Only the owner, or a manager they let run pay, can open pay slips.' : 'The pay slips could not be loaded. Reload the page.')) }, [id, read])
  return <main style={{ maxWidth: 640, margin: '0 auto', padding: '16px 16px 60px', color: '#1F2A24', background: '#fff', minHeight: '100vh', fontFamily: 'Inter, system-ui, sans-serif' }}>
    <style>{`@media print{.no-print{display:none!important}.slip{break-after:page;border:none!important}.slip:last-of-type{break-after:auto}}`}</style>
    <div className="no-print" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}><button type="button" style={btn} onClick={() => window.history.back()}>Back</button>{!!d?.payslips.length && <button type="button" style={{ ...btn, background: '#2D5240', color: '#fff' }} onClick={() => window.print()}>Print or save as PDF</button>}</div>
    {err && <p role="alert" style={{ fontSize: 15 }}>{err}</p>}
    {!d && !err && <p aria-busy="true" style={{ fontSize: 15 }}>Getting the pay slips…</p>}
    {d && d.missing.length > 0 && <section className="no-print" style={{ padding: '12px 14px', marginBottom: 14, borderRadius: 12, background: '#FFF6E5', border: '1px solid #E4C27F', fontSize: 14.5, lineHeight: 1.5 }}><b>Before you hand these out</b><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{d.missing.map(m => <li key={m}>{m}</li>)}</ul></section>}
    {d && !d.payslips.length && <p style={{ fontSize: 15 }}>There is nobody in this pay run.</p>}
    {d?.payslips.map((p, i) => <section key={(p.staff_member_id ?? '') + i} className="slip" style={{ border: '1px solid #DDE5DF', borderRadius: 14, padding: 18, marginBottom: 14 }}>
      <h1 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 2px' }}>Pay slip</h1>
      <p style={{ fontSize: 14.5, margin: '0 0 10px', lineHeight: 1.5 }}>{formatAuDate(p.period.from)} to {formatAuDate(p.period.to)}. {p.paid_on ? `${slipState(p)}.` : p.approved ? <b>{slipState(p)}.</b> : <b>Draft: this pay run is not approved, so nobody has been paid.</b>}</p>
      <PayslipBody p={p} fundNote="The super fund is not on file." />
      {p.notes.map(n => <p key={n} style={{ fontSize: 14, color: '#55655C', margin: '6px 0 0' }}>{n}</p>)}
    </section>)}
  </main>
}
