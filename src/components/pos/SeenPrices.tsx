'use client'
import { useRead } from '@/lib/query/use-read'
import type { CostFell } from '@/lib/pos/cost-fell'

interface Answer { price: number; cost: number | null; cost_from: string | null; margin: number | null; seen: Array<{ who: string; where: string | null; price: number; at: string; url: string | null }>; fell: CostFell | null }
const $ = (n: number) => 'A$' + n.toFixed(2), day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
const old = (iso: string) => Date.now() - Date.parse(iso) > 30 * 86_400_000
/** M104e — what other shops were seen charging, beside what this one keeps. */
export default function SeenPrices({ productId }: { productId: string }) {
  const { data: d, error } = useRead<Answer>(`/api/pos/products/${encodeURIComponent(productId)}/seen-prices`)
  const cell: React.CSSProperties = { padding: '10px 14px', fontSize: 14, textAlign: 'left', verticalAlign: 'top' }
  return (
    <section aria-label="Prices elsewhere" style={{ background: 'var(--bg-surface)', color: 'var(--text-primary)', borderRadius: 14, overflow: 'hidden' }}>
      <h3 style={{ margin: 0, padding: '13px 18px', borderBottom: '1px solid var(--divider)', fontSize: 14, fontWeight: 700 }}>Prices elsewhere</h3>
      <div style={{ padding: '12px 18px', fontSize: 14, lineHeight: 1.5 }}>
        {!d ? <p style={{ margin: 0 }}>{error ? 'These prices could not be read. Reload the page.' : 'Loading…'}</p> : <>
          <p style={{ margin: 0 }}>Your price {$(d.price)}. Cost {d.cost === null ? 'unknown' : `${$(d.cost)}, ${d.cost_from}`}. You keep {d.margin === null ? 'unknown' : `${d.margin}%`}.</p>
          {d.fell && <p style={{ margin: '8px 0 0', padding: '10px 12px', border: '1px solid var(--divider)', borderRadius: 10 }}><strong>{d.fell.price === 'same' ? 'Your cost fell, your price has not moved.' : 'Your cost fell.'}</strong> It was {$(d.fell.from)} on {day(d.fell.was_at)} and {$(d.fell.to)} since {day(d.fell.at)}. {d.fell.price === 'same' ? `You sold it at the same ${$(d.price)} before that.` : d.fell.price === 'moved' ? 'Your price has changed since then.' : 'Whether your price has changed since is unknown: there is no earlier sale to compare with.'}</p>}
          {d.seen.length === 0 && <p style={{ margin: '8px 0 0' }}>No other shop&apos;s price has been found for this item. <a href="/pos/competitors" style={{ color: 'inherit', textDecoration: 'underline' }}>Look for prices</a></p>}
        </>}
      </div>
      {d && d.seen.length > 0 && <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>{['Shop', 'Price', 'Against yours', 'Seen'].map(h => <th key={h} style={{ ...cell, fontSize: 12, color: 'var(--text-secondary)' }}>{h}</th>)}</tr></thead>
        <tbody>{d.seen.map(s => { const gap = s.price - d.price; return (
          <tr key={(s.url ?? '') + s.who} style={{ borderTop: '1px solid var(--divider)' }}>
            <td style={cell}>{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>{s.who}</a> : <>{s.who}<div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Seen by you, from a picture</div></>}{s.where && <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{s.where}</div>}</td>
            <td style={cell}>{$(s.price)}</td><td style={cell}>{Math.abs(gap) < 0.005 ? 'same' : `${$(Math.abs(gap))} ${gap < 0 ? 'cheaper' : 'dearer'}`}</td>
            <td style={cell}>{day(s.at)}{old(s.at) ? ', may be out of date' : ''}</td>
          </tr>) })}</tbody></table></div>}
    </section>
  )
}
