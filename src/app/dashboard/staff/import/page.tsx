'use client'
/** TEAM-3 — bring your team across from a spreadsheet: pick the file, read what would happen, then add them. */
import { useState } from 'react'
import Link from 'next/link'
import type { ImportPlan } from '@/lib/staff/staff-import'
import { CatchInput } from '@/components/catch'
import { btn, C, card, field, lab, para, row, send } from '@/components/staff/hr-ui'

export default function ImportPage() {
  const [csv, setCsv] = useState(''), [plan, setPlan] = useState<ImportPlan | null>(null), [busy, setBusy] = useState(false), [added, setAdded] = useState(0)
  const go = async (confirm: boolean) => { setBusy(true); const r = await send('/api/staff/import', 'POST', { csv, confirm }) as { plan?: ImportPlan; added?: number } | null; setBusy(false); if (r?.plan) setPlan(r.plan); if (r?.added) { setAdded(r.added); setPlan(null); setCsv('') } }
  const n = plan?.rows.filter(r => r.person).length ?? 0
  return (
    <div style={{ padding: '20px 16px', maxWidth: 760, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <Link href="/dashboard/staff" style={{ color: C.muted, fontSize: 14, display: 'inline-block', padding: '10px 0' }}>← Staff</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 6px' }}>Bring your team across</h1>
      <p style={para}>Save your staff list from your other app or spreadsheet as a CSV file. The first line has to be the column names. Nobody is messaged and no logins are made: invite people when you are ready.</p>
      {added > 0 && <p role="status" style={{ ...card, fontSize: 15 }}>{added} {added === 1 ? 'person is' : 'people are'} on your team now. <Link href="/dashboard/staff/onboarding" style={{ color: C.text, fontWeight: 600 }}>Send them their paperwork</Link></p>}
      <section style={card}>
        <CatchInput label="Staff list" padText="Drop your staff list here" busy={busy} accept=".csv,text/csv,text/plain" onChange={async e => { const f = e.target.files?.[0]; setPlan(null); setAdded(0); if (f) setCsv(await f.text()) }} />
        <label style={lab}>Or paste it here<textarea value={csv} rows={5} placeholder={'First name,Last name,Mobile,Job,Type,Hourly rate\nSam,Ortiz,0400 000 000,Barista,Casual,32.50'} onChange={e => { setCsv(e.target.value); setPlan(null) }} style={{ ...field, resize: 'vertical', fontSize: 14 }} /></label>
        <div style={row}><button type="button" disabled={busy || csv.trim().length < 3} style={{ ...btn(true), opacity: busy || csv.trim().length < 3 ? 0.55 : 1 }} onClick={() => void go(false)}>{busy && !plan ? 'Reading…' : 'Look first'}</button></div>
      </section>
      {plan && <>
        <p style={para}>Read from: {plan.used.join(', ') || 'nothing'}.{plan.ignored.length ? ` Not used: ${plan.ignored.join(', ')}.` : ''}</p>
        {plan.refused.length > 0 && <p style={{ ...para, color: C.amber }}>Left out on purpose: {plan.refused.join(', ')}. Aria does not take tax file numbers, bank details or health details from a file. People add their own bank details in the staff app.</p>}
        {plan.rows.map(r => <section key={r.line} style={{ ...card, padding: '10px 14px' }}><b style={{ fontSize: 15.5 }}>{r.name}</b>{r.person ? <><span style={{ display: 'block', fontSize: 14.5, color: C.muted }}>{[r.person.position, r.person.employment_type.replace('_', ' '), r.person.mobile, r.person.pay_rate_cents ? `$${(r.person.pay_rate_cents / 100).toFixed(2)} an hour` : null].filter(Boolean).join(', ')}</span>{r.notes.map(x => <span key={x} style={{ display: 'block', fontSize: 14, color: C.amber, marginTop: 3 }}>{x}</span>)}</> : <span style={{ display: 'block', fontSize: 14.5, color: C.amber }}>{r.problem}</span>}</section>)}
        <button type="button" disabled={busy || !n} style={{ ...btn(true), opacity: busy || !n ? 0.55 : 1 }} onClick={() => void go(true)}>{n ? `Add ${n} ${n === 1 ? 'person' : 'people'}` : 'Nobody new to add'}</button>
      </>}
    </div>
  )
}
