'use client'
/** POS-2 — how the first payment on a layby was made, and why it was not saved when it was not. */
import { useRef, useState } from 'react'
import { newId } from '@/lib/pos/bill-cart'
export function useLaybyDeposit() {
  const [method, setMethod] = useState<'cash' | 'card' | null>(null), [error, setError] = useState<string | null>(null), id = useRef<string | null>(null)
  /** The same layby keeps its id until it is saved, so pressing Save twice makes one. */
  return { method, setMethod, error, setError, id: () => (id.current ??= newId()), done: () => { id.current = null; setMethod(null); setError(null) } }
}
export default function LaybyDeposit({ d }: { d: ReturnType<typeof useLaybyDeposit> }) {
  return (
    <div data-added="pos-2" style={{ display: 'grid', gap: 8 }}>
      <span style={{ fontSize: 14, color: 'var(--text-primary)' }}>How is the deposit paid?</span>
      <div style={{ display: 'flex', gap: 8 }}>{(['cash', 'card'] as const).map(m => <button key={m} type="button" aria-pressed={d.method === m} onClick={() => d.setMethod(m)} style={{ flex: 1, minHeight: 44, borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: d.method === m ? '#2D5240' : 'transparent', color: d.method === m ? '#fff' : 'var(--text-primary)', fontSize: 14, fontWeight: 600, fontFamily: 'inherit' }}>{m === 'cash' ? 'Cash' : 'Card'}</button>)}</div>
      {d.error && <p role="alert" style={{ margin: 0, padding: 10, borderRadius: 10, background: '#5B1F1A', color: '#fff', fontSize: 14 }}>{d.error}</p>}
    </div>
  )
}
