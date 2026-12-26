'use client'
/**
 * TEAM-3, TEAM-8 (bar 17) — a staff member's own pay slips, on their phone, from every approved pay run. Everything Fair Work asks a pay slip to
 * show is on it. "Paid" is said only of a pay somebody has marked as gone. Reads /api/staff/payslips/me, which returns only the signed-in
 * person's own lines. The newest is open.
 */
import { useEffect, useState } from 'react'
import { formatAuDate } from '@/lib/date-au'
import { slipState, type LeaveLeft, type Payslip } from '@/lib/staff/payslip'
import { useWords } from '@/components/staff-app/words'
import type { Phrase } from '@/lib/staff/portal-words'
import PayslipBody, { money } from '@/components/staff/PayslipBody'
import { Card, Empty, Failed, fs, LinkBtn, PageTop, Skeleton, T, useLoad } from '@/components/staff-app/ui'

export default function MyPayslips() {
  const { w, known, lang } = useWords(), { state, data: d, stale, reload } = useLoad<{ payslips: Payslip[]; leave_left?: LeaveLeft | null }>('/api/staff/payslips/me'), [open, setOpen] = useState<string | null>(null)
  // An older address for one pay slip ends here with that pay in it.
  useEffect(() => { const run = new URLSearchParams(window.location.search).get('run'); if (run) setOpen(run) }, [])
  const list = d?.payslips ?? [], shown = open === 'none' || list.some(p => p.run_id === open) ? open : list[0]?.run_id ?? null, left = d?.leave_left, note = { margin: '10px 0 0', fontSize: fs(14.5), color: T.muted, lineHeight: 1.45 } as const
  return (
    <div>
      <PageTop title={w('My pay slips')} sub={w('One for every pay you were in.')} right={<LinkBtn kind="plain" href="/staff/portal/wallet">{w('Back to pay')}</LinkBtn>} />
      {state === 'loading' && <Skeleton blocks={[220, 72]} />}
      {state === 'denied' && <Empty title={w('You are signed out')}>{w('Sign in again to see this page.')}</Empty>}
      {(state === 'failed' || stale) && <div style={{ marginBottom: 14 }}><Failed what={w('Your pay slips')} onTry={() => void reload()}>{d ? w('What is below may be out of date. Check your signal.') : undefined}</Failed></div>}
      {d && !list.length && <Empty title={w('No pay slips yet')}>{w('One appears here when your employer approves a pay with you in it.')}</Empty>}
      {list.map(p => (
        <Card key={p.run_id} style={{ marginBottom: 12 }}><div data-testid="my-payslip" data-run-id={p.run_id} data-paid-on={p.paid_on ?? ''} data-gross={p.gross_cents} data-net={p.net_cents}>
          <button type="button" aria-expanded={shown === p.run_id} onClick={() => setOpen(shown === p.run_id ? 'none' : p.run_id)} style={{ width: '100%', minHeight: 48, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: 'none', border: 'none', color: T.ink, fontFamily: 'inherit', fontSize: fs(16), cursor: 'pointer', textAlign: 'start', padding: 0 }}>
            <span><b>{w('{from} to {to}', { from: formatAuDate(p.period.from), to: formatAuDate(p.period.to) })}</b><span style={{ display: 'block', color: p.paid_on ? T.muted : T.amber, fontSize: fs(14.5) }}>{p.paid_on ? w('Paid {date}', { date: formatAuDate(p.paid_on) }) : known(slipState(p))}</span></span>
            <b style={{ whiteSpace: 'nowrap' }}>{money(p.net_cents)}</b>
          </button>
          {shown === p.run_id && <div style={{ marginTop: 8 }}>
            <PayslipBody p={p} fundNote={w('Your super fund is not on file. Give your fund details to your manager.')} />
            {left === null ? <p style={note}>{w('Your leave balance could not be read just now.')}</p> : left && left.rows.length > 0 && <p style={note}>{w('Leave left on {date}', { date: formatAuDate(left.as_at) })}: {left.rows.map((r, i) => <span key={r.leave_type} data-testid="my-payslip-leave" data-leave-type={r.leave_type} data-days={r.days}>{i ? ', ' : ''}{w(r.label as Phrase)}, {r.days === 1 ? w('1 day') : w('{n} days', { n: r.days })}</span>)}.</p>}
            <a data-testid="my-payslip-pdf" href={`/api/staff/payslips/me/pdf?run=${encodeURIComponent(p.run_id)}`} download style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 14, borderRadius: 10, background: T.deep, color: '#fff', fontSize: fs(15), fontWeight: 600, textDecoration: 'none' }}>{w('Save as PDF')}</a>
            {lang !== 'en' && <p style={note}>{w('The PDF is in English.')}</p>}
          </div>}
        </div></Card>
      ))}
    </div>
  )
}
