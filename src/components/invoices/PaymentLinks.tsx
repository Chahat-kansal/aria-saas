'use client'
/** MS-MONEY (M100) — a link for a payment with no invoice behind it: a deposit, a cake order. Says plainly when Stripe is not connected. */
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { dollars } from '@/lib/money/made'

interface Link { id: string; what: string; cents: number; state: 'open' | 'paid' | 'off'; paid_at: string | null; url: string | null }
interface View { ready: boolean; why_not: string | null; links: Link[] }
const plain = { minHeight: 44, background: 'none', border: 'none', padding: 0, color: '#7FB897', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } as const
const field = { background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--divider)', borderRadius: 8, fontSize: 16, fontFamily: 'inherit', padding: '0 12px', minHeight: 44, minWidth: 0, boxSizing: 'border-box' } as const

export function PaymentLinks({ businessId }: { businessId: string }) {
  const url = '/api/payments/links', read = useRead<View>(url + '?business_id=' + encodeURIComponent(businessId), { what: 'your payment links', quiet: true }), d = read.data
  const [open, setOpen] = useState(false), [what, setWhat] = useState(''), [amount, setAmount] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [copied, setCopied] = useState('')
  async function send(body: Record<string, unknown>) {
    setBusy(true); setError('')
    const r = await saveFetch(url, { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, ...body }) }), a = await r.json().catch(() => ({})) as { error?: string }
    if (r.ok) await read.reload(); else setError(a.error ?? 'That was not saved. Try again.')
    setBusy(false); return r.ok
  }
  async function make(e: React.FormEvent) { e.preventDefault(); const n = Number(amount.replace(/[$,\s]/g, '')); if (!amount.trim() || !Number.isFinite(n)) return setError('Type an amount, such as 50.'); if (await send({ action: 'make', what, amount: n })) { setWhat(''); setAmount('') } }
  if (!d) return null
  return (
    <section style={{ background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 12, padding: 16, color: 'var(--text-primary)' }} aria-label="Card payments">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '4px 16px' }}>
        <div style={{ minWidth: 0 }}><h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Get paid by card{d.ready ? '' : ': not connected'}</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '4px 0 0' }}>{d.ready ? 'Every invoice you send has a pay by card button. You can also make a link for anything else.' : d.why_not}</p></div>
        {(d.ready || d.links.length > 0) && <button type="button" style={plain} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Payment links'}</button>}
      </div>
      {open && <div style={{ marginTop: 12 }}>
        {d.ready && <form onSubmit={e => void make(e)} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <input aria-label="What it is for" placeholder="What it is for, such as a cake deposit" value={what} maxLength={120} onChange={e => setWhat(e.target.value)} style={{ ...field, flex: '3 1 220px' }} />
          <input aria-label="Amount in dollars" placeholder="Amount" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} style={{ ...field, flex: '1 1 100px' }} />
          <button type="submit" disabled={busy || !what.trim()} style={{ minHeight: 44, padding: '0 18px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#fff', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', opacity: busy || !what.trim() ? 0.6 : 1 }}>{busy ? 'Saving…' : 'Make a link'}</button>
        </form>}
        {error && <p role="alert" style={{ color: '#F87171', fontSize: 14, margin: '10px 0 0' }}>{error}</p>}
        {d.links.map(l => <div key={l.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0 16px', borderBottom: '1px solid var(--divider)', padding: '6px 0' }}>
          <span style={{ fontSize: 14, minWidth: 0, flex: '1 1 200px', overflowWrap: 'anywhere' }}>{l.what}, {dollars(l.cents / 100)}<span style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary)' }}>{l.state === 'paid' ? `Paid${l.paid_at ? ' ' + new Date(l.paid_at).toLocaleDateString('en-AU') : ''}` : l.state === 'off' ? 'Turned off' : 'Not paid yet'}</span></span>
          {l.url && <span style={{ display: 'flex', gap: 20 }}><button type="button" style={plain} onClick={() => void navigator.clipboard?.writeText(l.url!).then(() => { setCopied(l.id); setTimeout(() => setCopied(''), 2000) })}>{copied === l.id ? 'Copied' : 'Copy link'}</button><button type="button" style={plain} disabled={busy} onClick={() => void send({ action: 'off', id: l.id })}>Turn off</button></span>}
        </div>)}
      </div>}
    </section>
  )
}
