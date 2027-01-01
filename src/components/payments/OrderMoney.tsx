'use client'
/** MS-MONEY (M93d) — calling off an online order. Paid by card: one press, clearly worded, rejects it and sends the money back. What could not be sent stays in view. */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'

/** In cents. Null on an order that was not paid by card online. */
export interface CardMoney { paid: number; refunded: number; left: number; owed: number }
export const usd = (c: number) => '$' + (c / 100).toFixed(2)
const RED = '#f87171'
const base = { minHeight: 44, padding: '8px 16px', borderRadius: 10, fontSize: 14, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer' } as const
const no = { ...base, background: 'rgba(239,68,68,0.10)', color: RED, border: '1px solid rgba(239,68,68,0.3)' } as const
const keep = { ...base, background: 'transparent', color: 'var(--text-primary, #F0F4F0)', border: '1px solid var(--divider, rgba(255,255,255,.18))' } as const

/** `word` is the button: Reject, or Cancel order. `go` does both and is called once for each press; it is told whether money goes back, and the reason if one is asked for. */
export function CallOff({ word, card, askReason = false, disabled = false, go }: { word: string; card: CardMoney | null | undefined; askReason?: boolean; disabled?: boolean; go: (o: { refund: boolean; reason: string }) => Promise<void> }) {
  const [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [reason, setReason] = useState('')
  const money = card?.left ?? 0, verb = word.split(' ')[0]
  const press = async () => { if (busy) return; setBusy(true); await go({ refund: money > 0, reason: reason.trim() }); setBusy(false); setSure(false) }
  if (!sure) return <button type="button" disabled={disabled || busy} style={{ ...no, opacity: disabled || busy ? 0.6 : 1 }} onClick={() => (money > 0 || askReason ? setSure(true) : void press())}>{busy ? 'One moment…' : word}</button>
  return (
    <div role="group" aria-label={word} style={{ flex: '1 1 100%', display: 'grid', gap: 8, fontSize: 14, lineHeight: 1.5 }}>
      {money > 0 && <p style={{ margin: 0 }}>They paid {usd(card!.paid)} by card{card!.refunded > 0 ? ` and ${usd(card!.refunded)} has gone back` : ''}. This takes the order off and sends {usd(money)} back to their card.</p>}
      {askReason && <label style={{ display: 'grid', gap: 4, fontSize: 13 }}>Why, if you want to say<input value={reason} maxLength={200} onChange={e => setReason(e.target.value)} style={{ minHeight: 44, borderRadius: 10, border: '1px solid var(--divider, rgba(255,255,255,.18))', background: 'transparent', color: 'inherit', fontSize: 16, padding: '0 12px', fontFamily: 'inherit', minWidth: 0 }} /></label>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" disabled={busy} style={{ ...no, opacity: busy ? 0.6 : 1 }} onClick={() => void press()}>{busy ? 'One moment…' : money > 0 ? `${verb} and refund ${usd(money)}` : word}</button>
        <button type="button" disabled={busy} style={keep} onClick={() => setSure(false)}>Keep the order</button>
      </div>
    </div>
  )
}

/** On the order itself: still owed, with the button that sends it, or what has gone back. */
export function OrderRefund({ orderId, businessId, card, onDone }: { orderId: string; businessId: string | undefined; card: CardMoney | null | undefined; onDone: () => void | Promise<void> }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  if (!card || (!card.owed && !card.refunded)) return null
  async function send() {
    setBusy(true); setError('')
    const r = await saveFetch('/api/payments/refunds', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, kind: 'order', id: orderId }) })
    if (!r.ok) setError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'That did not go through. Press refund again: it can never be sent twice.')
    await onDone(); setBusy(false)
  }
  return (
    <div style={{ fontSize: 14, lineHeight: 1.5 }}>
      {card.refunded > 0 && <p style={{ margin: 0 }}>{usd(card.refunded)} refunded to their card.</p>}
      {card.owed > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}><b style={{ color: RED }}>Refund still owed: {usd(card.owed)}</b><button type="button" disabled={busy || !businessId} style={{ ...no, opacity: busy ? 0.6 : 1 }} onClick={() => void send()}>{busy ? 'Sending…' : `Refund ${usd(card.owed)}`}</button></div>}
      {error && <p role="alert" style={{ margin: '6px 0 0', color: RED }}>{error}</p>}
    </div>
  )
}
