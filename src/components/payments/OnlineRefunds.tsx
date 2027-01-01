'use client'
/** MS-MONEY (M93d) — send an online card payment back: an order, a gift card, a balance top-up. Owner only; the server refuses anyone else, and then nothing is shown. */
import { useState } from 'react'
import { useBusiness } from '@/components/providers/BusinessProvider'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { dollars } from '@/lib/money/made'

interface Payment { kind: 'order' | 'gift' | 'topup'; id: string; what: string; amount: number; at: string; refunded: number | null }
const CARD = 'bg-white rounded-2xl border border-[rgba(0,0,0,.08)] px-5 py-2 mb-4 text-[#1a1a16]', SOFT = 'text-[rgba(26,26,22,.7)]', LINE = '1px solid var(--divider, rgba(128,128,128,.3))'
const plain = { minHeight: 44, background: 'none', border: 'none', padding: 0, color: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3 } as const

export function OnlineRefunds() {
  const bid = useBusiness()?.id, url = '/api/payments/refunds', read = useRead<{ payments: Payment[] }>(bid ? url + '?business_id=' + encodeURIComponent(bid) : null, { what: 'your online card payments', quiet: true }), list = read.data?.payments ?? []
  const [open, setOpen] = useState(false), [all, setAll] = useState(false), [sure, setSure] = useState(''), [busy, setBusy] = useState(false), [said, setSaid] = useState<{ id: string; text: string; bad: boolean } | null>(null)
  async function refund(p: Payment) {
    setBusy(true); setSaid(null)
    const r = await saveFetch(url, { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: bid, kind: p.kind, id: p.id }) }), a = await r.json().catch(() => ({})) as { amount?: number; note?: string | null; error?: string }
    setSaid(r.ok ? { id: p.id, text: `${dollars(a.amount ?? 0)} is on its way back to their card.${a.note ? ' ' + a.note : ''}`, bad: !!a.note } : { id: p.id, text: a.error ?? 'That did not go through. Press refund again: it can never be sent twice.', bad: true })
    setSure(''); await read.reload(); setBusy(false)
  }
  if (!list.length) return null
  return (
    <section className={CARD} aria-label="Online card payments">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ ...plain, textDecoration: 'none', width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span>Refund an online card payment</span><span className={SOFT}>{open ? 'Close' : 'Open'}</span></button>
      {open && <><p className={SOFT} style={{ fontSize: 14, margin: '0 0 8px', lineHeight: 1.5 }}>The last 90 days. Money goes back to the card that paid. For a gift card or a top-up, only what has not been spent.</p>
        {(all ? list : list.slice(0, 20)).map(p => <div key={p.kind + p.id} style={{ borderTop: LINE, padding: '6px 0' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0 16px' }}>
            <span style={{ fontSize: 14, flex: '1 1 180px', minWidth: 0, overflowWrap: 'anywhere' }}>{p.what}, {dollars(p.amount)}<span className={SOFT} style={{ display: 'block', fontSize: 13 }}>{new Date(p.at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}{p.refunded !== null ? `. ${dollars(p.refunded)} refunded` : ''}</span></span>
            {p.refunded === null && (sure === p.id ? <span style={{ display: 'flex', gap: 16 }}><button type="button" disabled={busy} style={{ ...plain, color: '#ef4444' }} onClick={() => void refund(p)}>{busy ? 'Sending…' : 'Yes, refund'}</button><button type="button" disabled={busy} style={plain} onClick={() => setSure('')}>Keep it</button></span> : <button type="button" disabled={busy} style={plain} onClick={() => { setSaid(null); setSure(p.id) }}>Refund</button>)}
          </div>
          {said?.id === p.id && <p role={said.bad ? 'alert' : 'status'} style={{ fontSize: 14, margin: '0 0 6px', lineHeight: 1.5, ...(said.bad ? { color: '#ef4444' } : {}) }}>{said.text}</p>}
        </div>)}
        {!all && list.length > 20 && <button type="button" style={plain} onClick={() => setAll(true)}>Show all {list.length}</button>}</>}
    </section>
  )
}
