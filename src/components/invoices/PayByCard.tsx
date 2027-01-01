'use client'
/** MS-MONEY (M100) — the customer's one button. It opens Stripe's page; the card is never typed into Aria. */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'

export function PayByCard({ url, body, amount }: { url: string; body: Record<string, string>; amount: string }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function go() {
    setBusy(true); setError('')
    const r = await saveFetch(url, { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json().catch(() => ({})) as { url?: string; error?: string }
    if (r.ok && d.url) window.location.href = d.url
    else { setError(d.error ?? 'The payment could not start. Nothing was charged. Please try again.'); setBusy(false) }
  }
  return <>
    {error && <p role="alert" style={{ fontSize: 14, color: '#b3261e', margin: '0 0 12px', lineHeight: 1.5 }}>{error}</p>}
    <button type="button" onClick={() => void go()} disabled={busy} style={{ width: '100%', minHeight: 48, background: busy ? '#a0b8ac' : '#2D5240', color: '#fff', border: 'none', borderRadius: 8, fontSize: 16, fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontFamily: 'inherit' }}>{busy ? 'Opening…' : `Pay ${amount} by card`}</button>
    <p style={{ fontSize: 13, color: '#56645c', margin: '8px 0 0' }}>You pay on Stripe’s secure page.</p>
  </>
}
