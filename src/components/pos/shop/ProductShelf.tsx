'use client'
/** The products as they stand in the shop: on shelves, each with its price ticket. Tapping one shows everything the list shows, and the same buttons. */
import EmptyFigure from './EmptyFigure'
import { useEffect, useState, type ReactNode } from 'react'
import { AvailabilityToggle, hasAvailabilityButton } from '@/components/pos/Availability'
import Goods from './Goods'
import { stockWords } from './words'

export interface ShelfProduct { id: string; name: string; sku: string | null; barcode: string | null; price: number; cost_price: number | null; stock_quantity: number | null; low_stock_threshold: number | null; track_stock: boolean; is_active: boolean; status?: string | null; image_url: string | null; pos_categories?: { name: string; color: string } | null }
const $ = (n: number) => '$' + (Number(n) || 0).toFixed(2)
export default function ProductShelf<P extends ShelfProduct>({ products, loading, empty, sizes, selected, onSelect, onToggle, actions }: {
  products: P[]; loading: boolean; empty: string; sizes: Record<string, number>; selected: Set<string>; onSelect: (id: string) => void; onToggle: (p: { id: string; status?: string | null }, soldOut: boolean) => void; actions: (p: P) => ReactNode
}) {
  const [open, setOpen] = useState<string | null>(null), p = products.find(x => x.id === open)
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null) }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [open])
  if (loading) return <p className="sp-quiet" role="status">Stocking the shelves…</p>
  if (!products.length) return <p className="sp-quiet"><EmptyFigure name="Stack" />{empty}</p>
  const margin = p?.cost_price && p.price > 0 ? ((p.price - p.cost_price) / p.price) * 100 : null
  return <>
    <ul className="sp-shelf" data-own="">{products.map(x => { const [words, look] = stockWords(x), gone = x.status === 'sold_out' || (x.track_stock && (x.stock_quantity ?? 0) <= 0); return (
      <li key={x.id}><button type="button" onClick={() => setOpen(x.id)} aria-label={`${x.name}, ${$(x.price)}, ${words}`} data-off={!x.is_active || undefined} data-picked={selected.has(x.id) || undefined}>
        <span className="sp-stand"><Goods name={x.name} category={x.pos_categories?.name} image={x.image_url} gone={gone} /></span><i />
        <span className="sp-ticket" data-low={look || undefined}><b>{$(x.price)}</b><span>{x.name}</span><small>{words}{(sizes[x.id] ?? 0) > 0 ? `, ${sizes[x.id]} size${sizes[x.id] === 1 ? '' : 's'}` : ''}</small></span>
      </button></li>) })}</ul>
    {p && <div className="sp-back" onClick={() => setOpen(null)}><div role="dialog" aria-modal="true" aria-label={p.name} className="sp-sheet" onClick={e => e.stopPropagation()}>
      <header><Goods name={p.name} category={p.pos_categories?.name} image={p.image_url} size={64} /><div><h2>{p.name}</h2><small>{p.sku ? `SKU ${p.sku}` : p.barcode ?? 'No SKU'}{p.pos_categories ? `, ${p.pos_categories.name}` : ''}</small></div><button type="button" className="sp-plain" onClick={() => setOpen(null)}>Close</button></header>
      <dl>
        <div><dt>Price</dt><dd>{$(p.price)}</dd>{(sizes[p.id] ?? 0) > 0 && <small>{sizes[p.id]} size{sizes[p.id] === 1 ? '' : 's'}</small>}</div>
        <div><dt>Cost</dt><dd>{p.cost_price != null ? $(p.cost_price) : '—'}</dd>{margin != null && <small>{margin.toFixed(1)}% margin</small>}</div>
        <div><dt>Stock</dt><dd>{p.track_stock ? p.stock_quantity ?? 0 : '—'}</dd><small>{stockWords(p)[0]}</small></div>
      </dl>
      <div className="sp-acts">{p.is_active && hasAvailabilityButton(p) && <AvailabilityToggle product={p} onToggle={onToggle} />}{actions(p)}</div>
      <label className="sp-tick"><input type="checkbox" checked={selected.has(p.id)} onChange={() => onSelect(p.id)} /> Select, to change several at once</label>
    </div></div>}
  </>
}
