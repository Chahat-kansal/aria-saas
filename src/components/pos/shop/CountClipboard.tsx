'use client'
/** A stock count on a clipboard: one product at a time, with the rest below. The page keeps the counts; this only shows them and changes them. */
import EmptyFigure from './EmptyFigure'
import { useState } from 'react'
import Goods from './Goods'
import { difference } from './words'

interface Counted { id: string; name: string; sku: string | null; stock_quantity: number | null; pos_categories?: { name: string; color: string } | null }
const number = (v: string | undefined) => parseInt(v || '0') || 0

function Tally({ n }: { n: number }) {
  const show = Math.min(n, 50)
  return <svg data-own="" aria-hidden viewBox="0 0 314 34" height="34" width="314" stroke="#1C1A14" strokeWidth="3" strokeLinecap="round">{Array.from({ length: show }, (_, i) => { const g = Math.floor(i / 5), k = i % 5, step = show > 25 ? 31 : 62, x = 20 + g * step, w = show > 25 ? 5 : 9; return <path key={i} d={k < 4 ? `M${x + k * w} 5l-2 24` : `M${x - 6} 26l${w * 4 + 5}-18`} /> })}</svg>
}
export default function CountClipboard({ products, counts, onCount, loading, empty }: { products: Counted[]; counts: Record<string, string>; onCount: (id: string, value: string) => void; loading: boolean; empty: string }) {
  const [at, setAt] = useState<string | null>(null)
  if (loading) return <p className="sp-quiet" role="status">Getting the count sheet…</p>
  if (!products.length) return <p className="sp-quiet"><EmptyFigure name="Stack" />{empty}</p>
  const p = products.find(x => x.id === at) ?? products[0], system = p.stock_quantity ?? 0, n = number(counts[p.id]), i = products.indexOf(p)
  const go = (id: string) => { setAt(id); document.querySelector('.sp-clip')?.scrollIntoView({ block: 'nearest' }) }
  return (
    <div className="sp-count">
      <section className="sp-clip" data-own="" aria-label={'Counting ' + p.name}>
        <header><Goods name={p.name} category={p.pos_categories?.name} /><div><h2>{p.name}</h2><small>{[p.sku && `SKU ${p.sku}`, p.pos_categories?.name].filter(Boolean).join(', ') || 'No SKU'}</small></div></header>
        <div className="sp-dial">
          <button type="button" aria-label="One less" disabled={n <= 0} onClick={() => onCount(p.id, String(Math.max(0, n - 1)))}>−</button>
          <input type="number" min="0" inputMode="numeric" aria-label={`How many ${p.name} did you count?`} value={counts[p.id] ?? ''} onChange={e => onCount(p.id, e.target.value)} onFocus={e => e.target.select()} />
          <button type="button" aria-label="One more" data-more="" onClick={() => onCount(p.id, String(n + 1))}>+</button>
        </div>
        <Tally n={n} />
        <dl><div><dt>System says</dt><dd>{system}</dd></div><div><dt>You counted</dt><dd>{n}</dd></div><div><dt>Difference</dt><dd data-off={n !== system || undefined}>{difference(system, n)}</dd></div></dl>
        <footer><button type="button" disabled={i === 0} onClick={() => go(products[i - 1].id)}>Back</button><span>{i + 1} of {products.length}</span><button type="button" disabled={i === products.length - 1} onClick={() => go(products[i + 1].id)}>Next</button></footer>
      </section>
      <ul className="sp-rows">{products.map(x => { const s = x.stock_quantity ?? 0, c = number(counts[x.id]); return (
        <li key={x.id}><button type="button" aria-current={x.id === p.id || undefined} onClick={() => go(x.id)}><span><b>{x.name}</b><small>System {s}</small></span><span data-off={c !== s || undefined}><b>{c}</b><small>{difference(s, c)}</small></span></button></li>) })}</ul>
    </div>
  )
}
