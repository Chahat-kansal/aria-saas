'use client'
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { needsPrice } from '@/lib/wholesale/price'

function LinePrice({ orderId, item, onSaved }: { orderId: string; item: { id: string; name: string }; onSaved: () => void }) {
  const [v, setV] = useState(''), [busy, setBusy] = useState(false), n = Number(v), ok = v.trim() !== '' && Number.isFinite(n) && n >= 0
  const send = (url: string, method: string, body: unknown) => saveFetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const save = async () => {
    setBusy(true)
    const base = '/api/wholesale/orders/' + orderId
    if ((await send(base + '/items/' + item.id, 'PATCH', { unit_price: n })).ok && (await send(base + '/totals', 'POST', {})).ok) onSaved()
    setBusy(false)
  }
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <input aria-label={'Price for ' + item.name} placeholder="Type a price" inputMode="decimal" value={v} onChange={e => setV(e.target.value.replace(/[^\d.]/g, ''))} style={{ width: 104, minHeight: 44, fontSize: 16, padding: '0 8px', borderRadius: 8, border: '1px solid #b45309', background: '#fff', color: '#111' }} />
      <button type="button" disabled={!ok || busy} onClick={() => void save()} style={{ minHeight: 44, padding: '0 12px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#fff', fontSize: 13, fontWeight: 600, opacity: !ok || busy ? 0.5 : 1 }}>{busy ? 'Saving' : 'Save'}</button>
    </span>
  )
}

/** The lines nobody has priced, above the order: a person types each one. The order cannot be sent until they have. */
export function PriceTheLines({ orderId, items, onSaved }: { orderId: string; items: Array<{ id: string; name: string; quantity: number; unit_price: number; retail_price: number | null }>; onSaved: () => void }) {
  const waiting = items.filter(needsPrice); if (!waiting.length) return null
  return (
    <section aria-label="Lines with no price" style={{ border: '1px solid #b45309', borderRadius: 12, padding: 16, marginBottom: 16, background: '#fff', color: '#111' }}>
      <p style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Type a price before you send this order</p>
      <p style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.5, color: '#555' }}>{waiting.length === 1 ? 'This item has' : 'These items have'} no list price. The price is for each one, before GST.</p>
      {waiting.map(i => (
        <div key={i.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
          <span style={{ fontSize: 15, overflowWrap: 'anywhere' }}>{Number(i.quantity)} x {i.name}</span><LinePrice orderId={orderId} item={i} onSaved={onSaved} />
        </div>
      ))}
    </section>
  )
}
