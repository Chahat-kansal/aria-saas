'use client'
/** The product being typed, as it will stand on the shelf. */
import { useTillChoice } from '@/lib/pos/till-design'
import Goods from './Goods'

export default function ShelfTicket({ name, price, category, image, allergens }: { name: string; price: string; category?: string; image?: string; allergens?: string[] }) {
  if (!useTillChoice()) return null
  const n = parseFloat(price)
  return (
    <div className="sp-new" data-own="" aria-hidden="true">
      <span className="sp-stand"><Goods name={name} category={category} image={image} size={96} /></span>
      <div><h2>{name.trim() || 'Your product'}</h2><b>{Number.isFinite(n) ? '$' + n.toFixed(2) : '$ –'}</b>{!!allergens?.length && <small>Contains {allergens.join(', ')}</small>}</div>
    </div>
  )
}
