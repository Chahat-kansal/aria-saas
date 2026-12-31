'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/**
 * TEAM-3 — on a pay run: is every pay slip complete under Fair Work, what was not paid or not taken and why, when super has
 * to reach the funds under Payday Super, and the files for other software. Sending to the ATO only appears as a button once
 * a lodging service is connected; until then the data is a download.
 */
import { useCallback, useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { formatAuDate } from '@/lib/date-au'
import type { Payslip } from '@/lib/staff/payslip'
import PayslipBody from './PayslipBody'

interface Data {
  payslips: Payslip[]; leave_balances: Array<{ staff_member_id: string; leave_type: string; days: number }> | null
  run: { id: string; status: string; paid_on: string | null; marked_paid_on?: string | null }; missing: string[]; pay_notes: string[]; payslip_rule: string
  super: { total_cents: number; due: { due: string | null; note?: string } | null; source: string; read_on: string; no_fund: string[] }
  stp: { lodging_connected: boolean; lodged_on: string | null }
}
const C = { card: 'var(--bg-surface)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))', amber: 'var(--team-warn, #D9822B)' }
const file: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 14px', borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', color: C.text, fontSize: 14.5, textDecoration: 'none' }
const money = (c: number) => '$' + ((Number(c) || 0) / 100).toFixed(2)

export function PayRunExtras({ runId }: { runId: string }) {
  const [d, setD] = useState<Data | null>(null), [said, setSaid] = useState(''), [busy, setBusy] = useState(false)
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<Data>(`/api/staff/payroll/${runId}/payslips`, { quiet: 'first' })) } catch { /* the run itself still shows */ } }, [runId, read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  if (!d) return null
  const lodge = async () => { setBusy(true); const r = await saveFetch(`/api/staff/payroll/${runId}/lodge`, { method: 'POST' }); setBusy(false); if (r.ok) { setSaid('Sent to the lodging service.'); void load() } }
  const f = (kind: string) => `/api/staff/payroll/${runId}/files?kind=${kind}`
  return (
    <section aria-label="Pay slips, super and files" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 16, marginTop: 16, color: C.text }}>
      <b style={{ fontSize: 15.5 }}>{d.missing.length ? `${d.missing.length} ${d.missing.length === 1 ? 'thing is' : 'things are'} missing from these pay slips` : 'Pay slips have everything Fair Work asks for'}</b>
      {d.missing.map(m => <p key={m} style={{ fontSize: 14.5, lineHeight: 1.5, margin: '6px 0 0', paddingLeft: 10, borderLeft: '3px solid ' + C.amber }}>{m}</p>)}
      <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, margin: '8px 0 0' }}>{d.payslip_rule}</p>
      {d.run.status === 'approved' && <MarkPaid key={d.run.marked_paid_on ?? 'none'} runId={runId} on={d.run.marked_paid_on ?? null} onDone={() => void load()} />}
      {/* TEAM-7 (bar 28) — each person's slip, with the leave they have left today: the same figure as on their phone. */}
      {d.payslips.length > 0 && <div style={{ marginTop: 12 }}>
        <b style={{ fontSize: 15 }}>Pay slips</b>
        <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, margin: '4px 0 6px' }}>{d.leave_balances ? 'Leave left is as of today, the same figure each person sees on their phone.' : 'Leave balances could not be read just now. Reload the page to try again.'}</p>
        {d.payslips.map((p, i) => {
          const left = (d.leave_balances ?? []).filter(b => p.staff_member_id && b.staff_member_id === p.staff_member_id)
          return (
            <details key={p.staff_member_id ?? i} data-testid="payslip" data-staff-id={p.staff_member_id ?? 'unknown'} data-run-id={runId} style={{ borderTop: '1px solid ' + C.line }}>
              <summary style={{ minHeight: 44, padding: '10px 0', cursor: 'pointer', fontSize: 14.5, lineHeight: 1.5 }}>
                <b>{p.employee}</b>, {money(p.net_cents)} to the bank
                {left.map(b => <span key={b.leave_type} data-testid="payslip-leave-balance" data-leave-type={b.leave_type} data-days={b.days} style={{ color: C.muted }}> · {b.days} days {b.leave_type === 'annual' ? 'annual leave' : b.leave_type === 'sick' ? 'sick leave' : `${b.leave_type} leave`} left</span>)}
              </summary>
              <div style={{ background: '#fff', color: '#1F2A24', borderRadius: 10, padding: 14, margin: '0 0 12px' }}><PayslipBody p={p} fundNote="Their super fund is not on file. Add it on their profile." /></div>
            </details>
          )
        })}
      </div>}
      {d.pay_notes.length > 0 && <div style={{ marginTop: 12 }}><b style={{ fontSize: 15 }}>Not paid, or not taken, in this run</b>{d.pay_notes.map(n => <p key={n} style={{ fontSize: 14.5, lineHeight: 1.5, margin: '6px 0 0' }}>{n}</p>)}</div>}
      <div style={{ marginTop: 14 }}>
        <b style={{ fontSize: 15 }}>Super: {money(d.super.total_cents)}</b>
        <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: '4px 0 0' }}>{!d.run.paid_on ? 'The date super is due by appears once the run is approved.' : d.super.due?.due ? `It has to reach each person’s fund by ${formatAuDate(d.super.due.due)}: 7 business days after ${d.run.marked_paid_on ? 'it was paid' : 'it was approved. Mark it as paid if the money went on another day'}.` : d.super.due?.note}</p>
        {d.super.no_fund.length > 0 && <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: '4px 0 0', color: C.amber }}>No super fund recorded for {d.super.no_fund.join(', ')}. Add it on their profile.</p>}
        <p style={{ fontSize: 13.5, color: C.muted, margin: '4px 0 0' }}>Payday Super, as read on <a href={d.super.source} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>ato.gov.au</a> on {formatAuDate(d.super.read_on)}. Weekends and public holidays are not counted. A new person’s first super can have longer: see Payroll, Super.</p>
      </div>
      <div style={{ marginTop: 14 }}>
        <b style={{ fontSize: 15 }}>Files for other software</b>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
          <a style={file} href={f('stp')}>STP data</a><a style={file} href={f('super')}>Super file</a><a style={file} href={f('myob')}>MYOB summary</a><a style={file} href={f('employment_hero')}>Employment Hero summary</a>
        </div>
        <p style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.5, margin: '8px 0 0' }}>The STP data names every amount in words; the ATO’s codes are added by lodging software. The MYOB and Employment Hero files are per-person summaries: match the columns when you import. No tax file number is in any file.</p>
        {d.stp.lodged_on ? <p style={{ fontSize: 14.5, margin: '8px 0 0' }}>Sent to the lodging service on {formatAuDate(d.stp.lodged_on)}.</p>
          : d.stp.lodging_connected ? <button type="button" disabled={busy || d.run.status !== 'approved'} onClick={() => void lodge()} style={{ ...file, marginTop: 8, background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #fff)', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600 }}>{busy ? 'Sending…' : 'Send STP to the ATO'}</button>
            : <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: '8px 0 0' }}>Connect a lodging service to send STP to the ATO from here. Until then, give the STP data to your accountant or payroll software.</p>}
        {said && <p role="status" style={{ fontSize: 14.5, margin: '6px 0 0' }}>{said}</p>}
      </div>
    </section>
  )
}

/** TEAM-8 — approving a run moves no money. Staff see "Paid" on their slips once somebody says here that it has gone, and when. */
function MarkPaid({ runId, on, onDone }: { runId: string; on: string | null; onDone: () => void }) {
  const [open, setOpen] = useState(false), [day, setDay] = useState(on ?? new Date().toLocaleDateString('en-CA')), [busy, setBusy] = useState(false)
  const go = async () => { setBusy(true); const r = await saveFetch(`/api/staff/payroll/${runId}/paid`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: day }) }); setBusy(false); if (r.ok) { setOpen(false); onDone() } }
  const b: React.CSSProperties = { ...file, background: 'transparent', fontFamily: 'inherit', cursor: 'pointer' }
  return <div data-testid="run-paid" data-paid-on={on ?? ''} style={{ marginTop: 12, fontSize: 14.5, lineHeight: 1.5 }}>
    <b style={{ fontSize: 15 }}>{on ? `Paid on ${formatAuDate(on)}` : 'Not marked as paid yet'}</b>
    {!on && <p style={{ margin: '4px 0 6px', color: C.muted }}>When the money has left your bank, say so here. Until then each pay slip says it is not marked as paid, and a pay slip has to show the payment date.</p>}
    {open ? <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginTop: 6 }}><label>Day it was paid<input type="date" value={day} onChange={e => setDay(e.target.value)} style={{ ...file, display: 'block', fontSize: 16, background: 'var(--team-field, transparent)' }} /></label><button type="button" data-testid="run-paid-save" disabled={busy || !day} style={b} onClick={() => void go()}>{busy ? 'Saving…' : 'Save'}</button><button type="button" style={b} onClick={() => setOpen(false)}>Cancel</button></div>
      : <button type="button" data-testid="run-paid-open" style={{ ...b, marginTop: on ? 6 : 0 }} onClick={() => setOpen(true)}>{on ? 'Change the day' : 'Mark as paid'}</button>}
  </div>
}
