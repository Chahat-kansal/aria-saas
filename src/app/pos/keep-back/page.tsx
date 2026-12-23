'use client'
import { useEffect, useState } from 'react'
import type { KeepBack } from '@/lib/pos/keep-back'

/** POS-2 — items nearly gone that a regular is due to buy, with who and why. */
const line = '1px solid color-mix(in srgb, currentColor 32%, transparent)'
const btn: React.CSSProperties = { minHeight: 44, minWidth: 64, padding: '8px 16px', borderRadius: 10, border: line, background: 'transparent', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }
const main: React.CSSProperties = { ...btn, border: 'none', background: '#2D5240', color: '#fff' }

export default function KeepBackPage() {
  const [data, setData] = useState<{ on: boolean; items: KeepBack[] } | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => { fetch('/api/pos/keep-back', { cache: 'no-store' }).then(async r => { const d = await r.json(); if (r.ok) setData(now => now ?? d); else setError(d.error ?? 'This could not be read.') }).catch(() => setError('No connection. Reload the page.')) }, [])
  async function turn(on: boolean) {
    if (!data) return
    setBusy(true); setError(null)
    const r = await fetch('/api/pos/till-options', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keep_back: { on } }) }).catch(() => null)
    setBusy(false)
    if (r?.ok) setData({ ...data, on }); else setError('This was not saved. Try again.')
  }
  return (
    <div style={{ padding: '24px 16px', maxWidth: 720, color: 'var(--text-primary)', fontFamily: "'Manrope',sans-serif" }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px' }}>Keep one back</h1>
      <p style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)', margin: '0 0 12px' }}>Items that are nearly gone, and a regular who usually buys them is due today or tomorrow. It is only a suggestion: anything can still be sold. It uses sales with a customer on them, and items you count.</p>
      {data && <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0 16px' }}><span style={{ flex: 1, fontSize: 15, fontWeight: 600 }}>Say so on the till, without names</span><button type="button" role="switch" aria-checked={data.on} aria-label="Say so on the till" disabled={busy} style={data.on ? main : btn} onClick={() => void turn(!data.on)}>{data.on ? 'On' : 'Off'}</button></div>}
      {error && <p role="alert" style={{ fontSize: 14, padding: 10, borderRadius: 10, background: '#5B1F1A', color: '#fff' }}>{error}</p>}
      {!data && !error && <p style={{ fontSize: 14 }}>Loading…</p>}
      {data?.items.length === 0 && <p style={{ fontSize: 15 }}>Nothing to keep back right now.</p>}
      <div style={{ display: 'grid', gap: 12 }}>{data?.items.map(i => (
        <section key={i.productId} style={{ border: line, borderRadius: 14, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 16, fontWeight: 700 }}><span style={{ overflowWrap: 'anywhere' }}>{i.name}</span><span style={{ whiteSpace: 'nowrap' }}>{i.left} left, keep {i.keep}</span></div>
          {i.people.map(p => <p key={p.customerId} style={{ fontSize: 14, lineHeight: 1.5, margin: '8px 0 0' }}><strong>{p.name}</strong>. {p.why}</p>)}
        </section>))}</div>
    </div>
  )
}
