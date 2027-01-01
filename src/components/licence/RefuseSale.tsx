'use client'
/** M222 — the third way out of the till's ID question: refused, and why. Kept with or without a signal. */
import { useState } from 'react'
import { REFUSED, REFUSED_KEYS } from '@/lib/licence/age'
import { noteRefusal } from '@/lib/licence/till-refusal'

const btn = { minHeight: 48, padding: '8px 14px', borderRadius: 12, border: '1px solid var(--border-default)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' } as const
export function RefuseSale({ businessId, items, onDone }: { businessId: string | null; items: string[]; onDone: () => void }) {
  const [asking, setAsking] = useState(false)
  if (!businessId) return null
  return (
    <div data-added="m222" style={{ padding: '0 24px 20px' }}>
      {!asking ? <button type="button" onClick={() => setAsking(true)} style={{ ...btn, width: '100%' }}>Refuse the sale</button> : (
        <div role="group" aria-label="Why is it refused?" style={{ display: 'grid', gap: 8 }}>
          <p style={{ margin: 0, fontSize: 15, color: 'var(--text-primary)' }}>Why is it refused? It goes on the refusal list.</p>
          {REFUSED_KEYS.filter(k => k !== 'nobody').map(k => <button key={k} type="button" onClick={() => { noteRefusal(businessId, k, items); onDone() }} style={{ ...btn, textAlign: 'left' }}>{REFUSED[k]}</button>)}
        </div>
      )}
    </div>
  )
}
