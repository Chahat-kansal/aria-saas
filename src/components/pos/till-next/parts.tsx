'use client'
/** TILL-NEXT — small pieces used only by /pos/terminal-next, the copy of the till in the new design. */
import { useEffect, useState, type ReactNode } from 'react'
import { LAYOUTS, type TerminalLayout } from '@/lib/terminal/layouts'
import type { OrderType } from '@/components/pos/OrderTypeSelector'
import { ProductImage } from '@/components/terminal/ProductImage'

const TYPES: { id: OrderType; label: string }[] = [
  { id: 'takeaway', label: 'Takeaway' }, { id: 'dine_in', label: 'Dine-in' }, { id: 'pickup', label: 'Pickup' },
  { id: 'delivery', label: 'Delivery' }, { id: 'drive_thru', label: 'Drive-thru' }, { id: 'phone', label: 'Phone' },
]

export function OrderTypes({ value, onChange }: { value: OrderType; onChange: (t: OrderType) => void }) {
  return (
    <div role="group" aria-label="Order type" className="tn-seg tn-types">
      {TYPES.map(t => <button key={t.id} type="button" aria-pressed={value === t.id} onClick={() => onChange(t.id)}>{t.label}</button>)}
    </div>
  )
}

export function ToolGroup({ name, children }: { name: string; children: ReactNode }) {
  return <section className="tn-group"><h3>{name}</h3><div>{children}</div></section>
}

/** How many of each item are already in the sale, drawn on its tile. Ids are database uuids; anything else is skipped. */
export function TileMarks({ cart }: { cart: { product: { id: string }; qty: number }[] }) {
  const n = new Map<string, number>()
  for (const i of cart) if (/^[\w-]+$/.test(i.product.id)) n.set(i.product.id, (n.get(i.product.id) ?? 0) + i.qty)
  if (n.size === 0) return null
  const css = Array.from(n, ([id, q]) => { const b = `.till-next .pos-product-grid button[data-product-id="${id}"]`; return `${b}{--ticket:#D9F54E;--ticket-ink:#11140A}${b}::after{content:"${Number(q)}"}` }).join('')
  return <style>{css}</style>
}

interface Scanned {
  id: string; name: string; price: number; stock_quantity?: number | null; track_stock?: boolean
  image_url?: string | null; image_source?: string | null; pos_categories?: { name: string } | null
}

/** True on screens wide enough for three columns. False until measured, so a phone never flashes the wide layout. */
export function useWide(px: number) {
  const [wide, setWide] = useState(false)
  useEffect(() => { const m = window.matchMedia?.(`(min-width: ${px}px)`); if (!m) return; const f = () => setWide(m.matches); f(); m.addEventListener?.('change', f); return () => m.removeEventListener?.('change', f) }, [px])
  return wide
}

/** A shop on a screen wide enough opens on the scan screen; until the business is known, nobody does. */
export const scansFirst = (businessId: string | null | undefined, food: boolean) => !!businessId && !food && !!window.matchMedia?.('(min-width: 1000px)').matches

export const PAY_WAYS = [
  { id: 'card', label: 'Card' }, { id: 'cash', label: 'Cash' }, { id: 'split', label: 'Split' },
  { id: 'gift_card', label: 'Gift card' }, { id: 'direct_deposit', label: 'Direct deposit' }, { id: 'preload', label: 'Store credit' },
] as const

/** The latest birthday of someone who is 18 today. */
export function bornBy(now = new Date()) {
  return new Date(now.getFullYear() - 18, now.getMonth(), now.getDate()).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' })
}

export const AriaMark = () => <svg width="22" height="22" viewBox="0 0 100 100" fill="none" stroke="var(--violet)" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 85 50 15l30 70M35 61h30" /></svg>

const TABS: TerminalLayout[] = ['search-first', 'grid', 'shelf', 'carousel', 'masonry']
export function LayoutTabs({ value, onChange }: { value: TerminalLayout; onChange: (l: TerminalLayout) => void }) {
  return <div role="group" aria-label="Layout" className="tn-tabs">{TABS.map(l => <button key={l} type="button" className="tn-plain" aria-pressed={value === l} onClick={() => onChange(l)}>{l === 'search-first' ? 'Scan' : l === 'grid' ? 'Grid' : LAYOUTS[l].label}</button>)}</div>
}

type Key = { id: string; name: string; price: number; image_url?: string | null; image_source?: string | null; pos_categories?: { name: string } | null }
export function QuickKeys({ items, onPick, onAll }: { items: Key[]; onPick: (p: { id: string }) => void; onAll: () => void }) {
  return (
    <div className="tn-keys">
      <p><span>Quick keys</span><button type="button" onClick={onAll}>See everything</button></p>
      <div>{items.map(p => <button key={p.id} type="button" data-product-id={p.id} onClick={() => onPick(p)}>
        <i aria-hidden="true"><ProductImage size={96} showShadow={false} product={{ id: p.id, name: p.name, category: p.pos_categories?.name ?? null, image_url: p.image_url ?? null, image_source: p.image_source ?? null }} /></i>
        <b>{p.name}</b><small>${(Number(p.price) || 0).toFixed(2)}</small></button>)}</div>
    </div>
  )
}

/** Shops scan more than they tap, so the last item in the sale is shown big enough to check at a glance. */
export function LastScanned({ product, name, unitPrice, qty, onEditPrice, onNote, onDiscount, discount }: {
  product: Scanned; name: string; unitPrice: number; qty: number; onEditPrice?: () => void; onNote: () => void; onDiscount: () => void; discount: string
}) {
  const left = product.track_stock && product.stock_quantity != null ? Number(product.stock_quantity) : null
  return (
    <aside className="tn-last" aria-label="Last item added">
      <div className="tn-bay">
        <div className="tn-last-pic" key={product.id}><ProductImage size={250} showShadow={false} product={{ id: product.id, name: product.name, category: product.pos_categories?.name ?? null, image_url: product.image_url ?? null, image_source: product.image_source ?? null }} /></div>
        <div className="tn-label">
          <h2>{name}</h2><strong>${(Number(unitPrice) || 0).toFixed(2)}</strong>
          <span>{product.pos_categories?.name}</span><span>{left !== null ? `${left} left, ` : ''}{qty} in this sale</span>
        </div>
      </div>
      <div className="tn-last-acts">
        {onEditPrice && <button type="button" onClick={onEditPrice}>Edit price</button>}
        <button type="button" onClick={onDiscount} title="Discount on the whole sale">{discount}</button>
        <button type="button" onClick={onNote}>Note</button>
      </div>
    </aside>
  )
}
