'use client'
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { PRICE_NOTES, PRICE_ORDER } from '@/lib/pos/customer-price'

/** M107 — which price the till charges, in the words of the code that decides it. Shown wherever prices are set. */
export default function PriceOrder() {
  const read = useRead<{ price_stack?: { on: boolean } }>('/api/pos/till-options'), [mine, setMine] = useState<boolean | null>(null), [said, setSaid] = useState<string | null>(null)
  const on = mine ?? read.data?.price_stack?.on ?? null
  async function set(v: boolean) {
    setMine(v); setSaid(null)
    const r = await saveFetch('/api/pos/till-options', { inline: true, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ price_stack: { on: v } }) }).catch(() => null)
    if (r?.ok) setSaid('Saved. Open tills follow within 5 minutes.'); else { setMine(!v); setSaid('This was not saved. Try again.') }
  }
  return (
    <details style={{ margin: '0 0 20px', fontSize: 14, lineHeight: 1.5, color: 'var(--text-primary)' }}>
      <summary style={{ minHeight: 44, display: 'list-item', lineHeight: '44px', fontWeight: 600, cursor: 'pointer' }}>Which price does the till charge?</summary>
      <ol style={{ margin: '0 0 8px', paddingLeft: 22, listStyle: 'decimal' }}>{PRICE_ORDER.map(t => <li key={t}>{t}</li>)}</ol>
      {PRICE_NOTES.map(t => <p key={t} style={{ margin: '0 0 6px' }}>{t}</p>)}
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44 }}><input type="checkbox" disabled={on === null} checked={on === true} onChange={e => void set(e.target.checked)} style={{ width: 20, height: 20, flexShrink: 0 }} />Allow a percentage off a timed price, and promotions on top of a customer price</label>
      {on === null && read.error && <p role="alert">This choice could not be read. Reload the page.</p>}
      {said && <p role="status">{said}</p>}
    </details>
  )
}
