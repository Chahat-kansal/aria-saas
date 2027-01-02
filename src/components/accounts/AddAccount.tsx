'use client'
/** MS-BOOK (M103) — pick a customer, set the most they may owe, and the till lets them buy on account. */
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { btn, C, field, toCents } from './kit'

interface Found { id: string; name: string; phone: string | null; email: string | null }
export function AddAccount({ days, have, busy, onSave }: { days: number; have: string[]; busy: boolean; onSave: (b: Record<string, unknown>) => Promise<void> }) {
  const [q, setQ] = useState(''), [who, setWho] = useState<Found | null>(null), [limit, setLimit] = useState(''), ask = q.trim().replace(/[,()%]/g, ' ')
  const r = useRead<{ customers: Found[] }>(!who && ask.length > 1 ? `/api/pos/customers?q=${encodeURIComponent(ask)}&limit=8` : null, { what: 'customers' }), cents = toCents(limit), ok = !!who && !!cents && cents > 0
  return (
    <section style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 16, marginBottom: 16, maxWidth: 560 }}>
      {who ? <p style={{ fontSize: 16, margin: '0 0 12px' }}><b>{who.name}</b> <button type="button" style={{ ...btn(), marginLeft: 8 }} onClick={() => setWho(null)}>Change</button></p> : <>
        <label style={{ fontSize: 15 }}>Which customer?<input value={q} onChange={e => setQ(e.target.value)} placeholder="Name, mobile or email" style={{ ...field, marginTop: 6 }} /></label>
        {(r.data?.customers ?? []).map(c => <button key={c.id} type="button" disabled={have.includes(c.id)} onClick={() => setWho(c)} style={{ ...btn(), display: 'block', width: '100%', textAlign: 'left', marginTop: 6, opacity: have.includes(c.id) ? 0.5 : 1 }}>{c.name}<span style={{ color: C.muted, fontWeight: 400 }}> {have.includes(c.id) ? 'has an account' : c.phone ?? c.email ?? ''}</span></button>)}
        {ask.length > 1 && r.loading && <p style={{ fontSize: 14, color: C.muted }}>Looking…</p>}
        {ask.length > 1 && r.data && !r.data.customers.length && <p style={{ fontSize: 14, color: C.muted }}>Nobody found. Add them as a customer first.</p>}
      </>}
      {who && <div style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap' }}><label style={{ fontSize: 15, display: 'grid' }}>The most they may owe<input inputMode="decimal" placeholder="500.00" value={limit} onChange={e => setLimit(e.target.value)} style={{ ...field, marginTop: 6, width: 160 }} /></label>
        <button type="button" disabled={busy || !ok} style={{ ...btn(true), opacity: busy || !ok ? 0.5 : 1 }} onClick={() => void onSave({ action: 'account', customer_id: who.id, on: true, limit_cents: cents, days: null })}>Open the account</button></div>}
      <p style={{ fontSize: 14, color: C.muted, margin: '12px 0 0' }}>Each sale is due {days} days after it was made. Over the limit, the till asks for a manager’s PIN.</p>
    </section>
  )
}
