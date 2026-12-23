'use client'
/** TILL-NEXT — small pieces used only by /pos/terminal-next, the copy of the till in the new design. */
import type { ReactNode } from 'react'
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
  const css = Array.from(n, ([id, q]) => `.till-next .pos-product-grid button[data-product-id="${id}"]{background:var(--tn-picked)!important}.till-next .pos-product-grid button[data-product-id="${id}"]::after{content:"${Number(q)}"}`).join('')
  return <style>{css}</style>
}

interface Scanned {
  id: string; name: string; price: number; stock_quantity?: number | null; track_stock?: boolean
  image_url?: string | null; image_source?: string | null; pos_categories?: { name: string } | null
}

/** Shops scan more than they tap, so the last item in the sale is shown big enough to check at a glance. */
export function LastScanned({ product, name, unitPrice, qty, onEditPrice, onNote }: {
  product: Scanned; name: string; unitPrice: number; qty: number; onEditPrice?: () => void; onNote: () => void
}) {
  const left = product.track_stock && product.stock_quantity != null ? Number(product.stock_quantity) : null
  return (
    <aside className="tn-last" aria-label="Last item added">
      <div className="tn-last-pic"><ProductImage size={220} showShadow={false} product={{ id: product.id, name: product.name, category: product.pos_categories?.name ?? null, image_url: product.image_url ?? null, image_source: product.image_source ?? null }} /></div>
      <h2>{name}</h2>
      {product.pos_categories?.name && <p>{product.pos_categories.name}</p>}
      <div className="tn-last-row"><strong>${(Number(unitPrice) || 0).toFixed(2)}</strong><span>{qty} in this sale{left !== null && <><br />{left} in stock</>}</span></div>
      <div className="tn-last-acts">
        {onEditPrice && <button type="button" onClick={onEditPrice}>Change price</button>}
        <button type="button" onClick={onNote}>Add note</button>
      </div>
    </aside>
  )
}
