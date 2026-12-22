'use client'
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { isSoldOut, isStockTracked, type StockFlags } from '@/lib/products/availability'

/** TILL-FIX-1 P1 — one tap, Available <-> Sold out. Shown for items that are not counted. */
export interface AvailabilityProduct extends StockFlags {
  id: string
  name: string
  status?: string | null
  is_active?: boolean | null
  pos_categories?: { name: string } | null
}

export const hasAvailabilityButton = (p: AvailabilityProduct) => p.status !== 'draft' && (isSoldOut(p) || !isStockTracked(p))

export function AvailabilityToggle({ product, onToggle }: { product: AvailabilityProduct; onToggle: (p: AvailabilityProduct, soldOut: boolean) => void }) {
  const out = isSoldOut(product)
  return (
    <button type="button" role="switch" aria-checked={!out} aria-label={product.name + ': ' + (out ? 'Sold out' : 'Available')}
      onClick={() => onToggle(product, !out)}
      style={{
        minHeight: 44, minWidth: 104, padding: '0 14px', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit',
        fontSize: 13, fontWeight: 700, flexShrink: 0, whiteSpace: 'nowrap',
        border: '1px solid ' + (out ? 'rgba(201,112,112,0.5)' : 'rgba(127,184,151,0.45)'),
        background: out ? 'rgba(201,112,112,0.14)' : 'rgba(127,184,151,0.14)', color: out ? '#E08B8B' : '#7FB897',
      }}>
      {out ? 'Sold out' : 'Available'}
    </button>
  )
}

/** The till's list: one tap opens it, the next flips an item. */
export function AvailabilityButton({ products, onToggle }: { products: AvailabilityProduct[]; onToggle: (p: AvailabilityProduct, soldOut: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const list = useMemo(() => products.filter(p => p.is_active !== false && hasAvailabilityButton(p)), [products])
  const outCount = useMemo(() => list.filter(isSoldOut).length, [list])
  const groups = useMemo(() => {
    const m = new Map<string, AvailabilityProduct[]>()
    const s = q.trim().toLowerCase()
    for (const p of list) {
      if (s && !p.name.toLowerCase().includes(s)) continue
      const k = p.pos_categories?.name ?? 'Other'
      m.set(k, [...(m.get(k) ?? []), p])
    }
    return Array.from(m.entries())
  }, [list, q])
  if (list.length === 0) return null

  return (
    <>
      <button type="button" data-added="till-fix-1" onClick={() => setOpen(true)} title="Mark items available or sold out"
        className="flex items-center justify-center text-xs rounded-lg whitespace-nowrap"
        style={{ minHeight: 44, padding: '5px 10px', flexShrink: 0, cursor: 'pointer', fontWeight: 600,
          border: '1px solid ' + (outCount ? 'rgba(201,112,112,0.5)' : 'var(--border-strong, #2A2540)'),
          background: outCount ? 'rgba(201,112,112,0.12)' : 'transparent', color: outCount ? '#E08B8B' : 'var(--text-secondary, #B9C7BE)' }}>
        {outCount ? 'Sold out (' + outCount + ')' : 'Availability'}
      </button>
      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label="Availability"
          style={{ position: 'fixed', inset: 0, zIndex: 9000, background: '#0E1812', color: '#E8EDE8', display: 'flex', flexDirection: 'column', fontFamily: "'Inter',system-ui,sans-serif" }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderBottom: '1px solid rgba(127,184,151,0.18)' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 17, fontWeight: 700 }}>Availability</div>
              <div style={{ fontSize: 12, color: 'rgba(232,237,232,0.6)' }}>Tap to switch. Customers cannot order a sold-out item.</div>
            </div>
            <button type="button" onClick={() => { setOpen(false); setQ('') }}
              style={{ minHeight: 44, minWidth: 64, borderRadius: 10, border: 'none', background: '#2D5240', color: '#CFE6D8', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>Done</button>
          </div>
          <div style={{ padding: '10px 14px' }}>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find an item" aria-label="Find an item"
              style={{ width: '100%', boxSizing: 'border-box', minHeight: 44, borderRadius: 10, border: '1px solid rgba(127,184,151,0.25)', background: 'rgba(255,255,255,0.04)', color: 'inherit', padding: '0 12px', fontSize: 16, fontFamily: 'inherit' }} />
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '0 14px 28px', maxWidth: 720, width: '100%', margin: '0 auto', boxSizing: 'border-box' }}>
            {groups.length === 0 && <p style={{ fontSize: 14, color: 'rgba(232,237,232,0.6)' }}>No item matches.</p>}
            {groups.map(([cat, items]) => (
              <section key={cat}>
                <h3 style={{ fontSize: 12, fontWeight: 600, color: '#7FB897', margin: '14px 0 4px' }}>{cat}</h3>
                {items.map(p => (
                  <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 0', borderBottom: '1px solid rgba(127,184,151,0.10)' }}>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 15, opacity: isSoldOut(p) ? 0.55 : 1 }}>{p.name}</span>
                    <AvailabilityToggle product={p} onToggle={onToggle} />
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>, document.body)}
    </>
  )
}
