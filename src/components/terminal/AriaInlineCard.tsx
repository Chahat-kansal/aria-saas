'use client'
import { useEffect, useMemo, useState } from 'react'
import { offerFor, type CardProduct, type Together } from '@/lib/pos/bought-together'

/**
 * Aria's suggestion on the till. POS-1 — it used to show products and prices that were written into this file
 * ("Schweppes Soda 1L $4.99"), and Add did nothing. It now shows only what this shop's own completed sales say
 * is bought together, at the till's own price, when it can be sold now; otherwise it shows nothing.
 * The counts are read once an hour in the background. Nothing here is awaited by a sale.
 */
interface Props {
  cartItems: Array<{ product_id?: string; name: string; category?: string | null }>
  /** What the till sells right now. Without it there is nothing to offer. */
  products?: CardProduct[]
  customer?: { name: string; visits?: number } | null
  onAddSuggestion?: (product: CardProduct) => void
}

interface Counts { days: number; by_product: Record<string, Together> }
const HOUR = 3_600_000, RETRY = 300_000
/** On the window, so it lasts exactly as long as the page does. */
type Page = { ariaPairs?: { until: number; counts: Promise<Counts | null> } | null; ariaPairsListening?: boolean }

function counts(): Promise<Counts | null> {
  const page = window as unknown as Page
  if (!page.ariaPairsListening) { page.ariaPairsListening = true; window.addEventListener('aria:business-changed', () => { page.ariaPairs = null }) }
  if (page.ariaPairs && page.ariaPairs.until > Date.now()) return page.ariaPairs.counts
  const mine = { until: Date.now() + HOUR, counts: fetch('/api/pos/basket-analysis').then(r => r.ok ? r.json() as Promise<Counts> : null).catch(() => null)
    .then(c => { if (!c) mine.until = Date.now() + RETRY; return c?.by_product && Object.keys(c.by_product).length ? c : null }) }
  page.ariaPairs = mine
  return mine.counts
}

export function AriaInlineCard({ cartItems, products, onAddSuggestion }: Props) {
  const [data, setData] = useState<Counts | null>(null)
  useEffect(() => { let on = true; void counts().then(c => { if (on && c) setData(c) }); return () => { on = false } }, [])
  const offer = useMemo(() => data && products ? offerFor(cartItems, data.by_product, products) : null, [data, cartItems, products])
  if (!offer || !data) return null

  return (
    <div className="aria-insight">
      <div className="aria-insight-header">
        <div className="aria-insight-mark">A</div>
        <span className="aria-insight-label">Aria · suggestion</span>
      </div>
      <div className="aria-insight-text">{offer.together} of {offer.sales} sales with {offer.because} also had {offer.product.name}, last {data.days} days.</div>
      <div className="aria-insight-action">
        <div className="aria-insight-suggest">
          <span>{offer.product.name}</span>
          <span className="price">${Number(offer.product.price).toFixed(2)}</span>
        </div>
        <button className="aria-insight-quick" onClick={() => onAddSuggestion?.(offer.product)}>
          + Add
        </button>
      </div>
    </div>
  )
}
