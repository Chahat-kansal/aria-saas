'use client'
/** M222 — an order with 18+ goods, for whoever hands it over: check ID, then say so, or refuse and say why. */
import { useState, type CSSProperties } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { lines18, REFUSED, REFUSED_KEYS, type HandOver as Hand, type RefusedWhy } from '@/lib/licence/age'

export interface HandOverProps {
  items: unknown; hand: Hand | null | undefined; delivery: boolean
  /** Saves it. Returns what was saved, or the words to show. */
  save: (body: { result: 'checked' | 'refused'; reason?: RefusedWhy }) => Promise<{ hand?: Hand; error?: string }>
  onSaved: (h: Hand) => void
  /** Light for the driver's page, dark for the staff screens. */
  light?: boolean
}
export function HandOver({ items, hand, delivery, save, onSaved, light = false }: HandOverProps) {
  const [why, setWhy] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const need = lines18(items)
  if (!need.length) return null
  const ink = light ? '#0a0a0a' : 'var(--text-primary, #F0F4F0)', line = light ? '#d1d5db' : 'var(--divider, rgba(255,255,255,.18))'
  const btn: CSSProperties = { minHeight: 48, padding: '8px 16px', borderRadius: 12, border: '1px solid ' + line, background: 'transparent', color: ink, fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', opacity: busy ? 0.6 : 1 }
  const go = async (body: Parameters<typeof save>[0]) => {
    setBusy(true); setErr('')
    const r = await save(body).catch(() => ({ error: 'That was not saved. Check your signal and try again.', hand: undefined }))
    setBusy(false)
    if (r.hand) { setWhy(false); onSaved(r.hand) } else setErr(r.error ?? 'That was not saved. Please try again.')
  }
  const names = need.map(i => i.product_name ?? 'Item').join(', ')
  return (
    <section aria-label="18+ items" style={{ border: '2px solid ' + (light ? '#b45309' : '#d9a441'), borderRadius: 14, padding: '14px 16px', color: ink, fontSize: 15, lineHeight: 1.5 }}>
      <p style={{ margin: 0, fontWeight: 700 }}>18+: {names}</p>
      {hand?.result === 'checked' ? <p role="status" style={{ margin: '4px 0 0' }}>ID checked{hand.by ? ` by ${hand.by}` : ''}. You can hand it over.</p>
        : hand?.result === 'refused' ? <p role="status" style={{ margin: '4px 0 0' }}>Refused{hand.reason ? `: ${hand.reason.toLowerCase()}` : ''}. Do not hand over the 18+ items. If it was paid for, the money back is given from the sale.</p>
          : <p style={{ margin: '4px 0 0' }}>Look at their ID. The photo must be them and they must be 18 or over. {delivery ? 'Hand it to a person, never leave it. ' : ''}Do not give it to anyone who is drunk.</p>}
      {why ? (
        <div role="group" aria-label="Why was it refused?" style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          {REFUSED_KEYS.filter(k => delivery || k !== 'nobody').map(k => <button key={k} type="button" disabled={busy} onClick={() => void go({ result: 'refused', reason: k })} style={{ ...btn, textAlign: 'left' }}>{REFUSED[k]}</button>)}
          <button type="button" disabled={busy} onClick={() => setWhy(false)} style={{ ...btn, border: 'none' }}>Back</button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
          {hand?.result !== 'checked' && <button type="button" disabled={busy} onClick={() => void go({ result: 'checked' })} style={{ ...btn, flex: 1, background: '#2D5240', borderColor: '#2D5240', color: '#fff' }}>ID checked</button>}
          {hand?.result !== 'refused' && <button type="button" disabled={busy} onClick={() => setWhy(true)} style={{ ...btn, flex: 1 }}>Refused</button>}
        </div>
      )}
      {err && <p role="alert" style={{ margin: '10px 0 0', color: light ? '#b3261e' : '#F6A5A0' }}>{err}</p>}
    </section>
  )
}
/** The staff screens' save. */
export const saveHandOver = (orderId: string): HandOverProps['save'] => async body => {
  const r = await saveFetch(`/api/pos/online-orders/${orderId}/age`, { method: 'POST', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return r.json().catch(() => ({ error: 'That was not saved. Please try again.' }))
}
