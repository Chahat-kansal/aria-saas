'use client'
/** POS-2 — "keep one back" at the till: one quiet line in the cart. It never stops, slows or changes a sale. */
import { useEffect, useMemo, useState } from 'react'
import { hintFor, type KeepBack } from '@/lib/pos/keep-back'

const EVERY = 20 * 60_000
export default function KeepBackHint({ cart }: { cart: Array<{ product: { id: string }; qty: number }> }) {
  const [list, setList] = useState<KeepBack[]>([]), [hidden, setHidden] = useState<string[]>([])
  useEffect(() => {
    let gone = false
    const load = () => { fetch('/api/pos/keep-back?till=1').then(r => (r.ok ? r.json() : null)).then(d => { if (!gone && Array.isArray(d?.items)) setList(d.items) }).catch(() => {}) } // no answer, no hint
    const first = setTimeout(load, 4000), again = setInterval(load, EVERY) // after the till is up
    return () => { gone = true; clearTimeout(first); clearInterval(again) }
  }, [])
  const empty = cart.length === 0
  useEffect(() => { if (empty) setHidden([]) }, [empty])
  const hints = useMemo(() => hintFor(list, cart.map(l => ({ productId: l.product.id, qty: l.qty }))).filter(h => !hidden.includes(h.productId)), [list, cart, hidden])
  if (hints.length === 0) return null
  return (
    <div data-added="pos-2" role="status" style={{ display: 'grid', gap: 4, padding: '4px 12px' }}>
      {hints.map(h => <div key={h.productId} style={{ display: 'flex', alignItems: 'center', gap: 8, borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 28%, transparent)', padding: '4px 4px 4px 12px', fontSize: 14, lineHeight: 1.4, color: 'var(--text-primary)' }}><span style={{ flex: 1 }}>{h.text}</span><button type="button" style={{ minHeight: 44, minWidth: 44, border: 'none', background: 'transparent', color: 'inherit', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }} onClick={() => setHidden(x => [...x, h.productId])}>OK</button></div>)}
    </div>
  )
}
