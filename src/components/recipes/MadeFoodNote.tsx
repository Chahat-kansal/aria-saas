'use client'
/** M123 — on the void and refund step. Made food is gone: a void or refund never puts its ingredients back. Said only where sales take ingredients off stock. */
import { useEffect, useState } from 'react'
import { runRead } from '@/lib/query/client'

export default function MadeFoodNote({ color = 'var(--text-secondary)' }: { color?: string }) {
  const [on, setOn] = useState(false)
  useEffect(() => { let here = true; runRead<{ active: boolean }>('/api/pos/recipes/active', { timeoutMs: 8000 }).then(r => { if (here) setOn(r.active === true) }).catch(() => { /* only a note: the void goes on without it */ }); return () => { here = false } }, [])
  return on ? <p data-added="made-food" style={{ margin: '0 0 12px', fontSize: 14, lineHeight: 1.45, color }}>Ingredients used to make the food are not put back in stock. If something was not made, add it back with a stock adjustment.</p> : null
}
