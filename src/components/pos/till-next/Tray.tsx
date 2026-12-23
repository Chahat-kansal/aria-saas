'use client'
/**
 * TILL-NEXT — the order as it will be handed over: every item in the sale, on a tray. Staff check the tray against the
 * counter instead of reading a list back. The list stays underneath for changing things.
 */
import { ProductImage } from '@/components/terminal/ProductImage'

interface Line { key: string; name: string; qty: number; product: { id: string; name: string; image_url?: string | null; image_source?: string | null; pos_categories?: { name: string } | null } }
const MOST = 12

/** Same item, same lean, every time it is drawn. */
const lean = (s: string, i: number) => { let h = i * 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 997; return (h % 9) - 4 }

export default function Tray({ lines, onPick, empty }: { lines: Line[]; onPick: (l: Line) => void; empty: string }) {
  const all = lines.flatMap(l => Array.from({ length: Math.max(1, Math.min(MOST, Math.ceil(l.qty))) }, (_, i) => ({ l, i })))
  const shown = all.slice(0, MOST), extra = lines.reduce((n, l) => n + Math.ceil(l.qty), 0) - shown.length
  const front = shown.length <= 4 ? shown.length : Math.ceil(shown.length / 2), rows = [shown.slice(front), shown.slice(0, front)]
  const size = shown.length <= 2 ? 116 : shown.length <= 4 ? 100 : shown.length <= 8 ? 82 : 68
  return (
    <div className="tn-tray" role="group" aria-label={lines.length ? 'On the tray' : empty}>
      {lines.length === 0 && <p>{empty}</p>}
      {rows.map((row, r) => row.map(({ l, i }, c) => (
        <button key={l.key + i} type="button" className="tn-dish" title={l.name} aria-label={`${l.name}, ${l.qty} in this sale`} onClick={() => onPick(l)}
          style={{ left: `${9 + (82 * (c + 0.5)) / row.length}%`, bottom: r === 1 ? (shown.length > 4 ? '9%' : '17%') : '36%', width: size, height: size, ['--lean' as string]: `${lean(l.key, i)}deg` }}>
          <ProductImage size={size} showShadow={false} product={{ id: l.product.id, name: l.product.name, category: l.product.pos_categories?.name ?? null, image_url: l.product.image_url ?? null, image_source: l.product.image_source ?? null }} />
        </button>
      )))}
      {extra > 0 && <span className="tn-more">+{extra} more</span>}
    </div>
  )
}
