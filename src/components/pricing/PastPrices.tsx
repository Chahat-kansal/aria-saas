'use client'
/** M214 — under a price change: what the shop's own past price changes did to the amount sold. */
import { useRead } from '@/lib/query/use-read'
import { formatAuDate } from '@/lib/date-au'
import { moveWords, type PriceMoves } from '@/lib/pricing/price-moves'

const signed = (n: number) => (n > 0 ? '+' : '') + n.toFixed(0) + '%'
export function PastPrices({ businessId, productId, now, to }: { businessId: string; productId: string; now: number | null; to: number | null }) {
  const r = useRead<PriceMoves>(`/api/pos/price-moves?business_id=${encodeURIComponent(businessId)}&product_id=${encodeURIComponent(productId)}`, { what: 'past price changes', quiet: true })
  // Somebody who may not see sales is told so by the server's own words.
  const d = r.data ?? (r.error ? 'failed' as const : null)
  const soft = { fontSize: 13, color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 } as const
  return (
    <div style={{ borderTop: '1px solid var(--divider)', marginTop: 4, marginBottom: 12, paddingTop: 12 }} aria-live="polite">
      <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 4px' }}>What past price changes did</p>
      {d === null ? <p style={soft}>Reading your sales…</p> : d === 'failed' ? <p style={soft}>{r.error}</p> : <>
        <p style={soft}>{moveWords(d, now, to)}</p>
        {d.moves.map(m => (
          <div key={m.on} style={{ borderTop: '1px solid var(--divider)', marginTop: 8, paddingTop: 8, fontSize: 13, lineHeight: 1.5, fontVariantNumeric: 'tabular-nums' }}>
            <b>{formatAuDate(m.on)}: ${m.from.toFixed(2)} to ${m.to.toFixed(2)}</b> ({signed(m.price_pct)})
            <div style={{ color: 'var(--text-secondary)' }}>Sold {m.before} a day before and {m.after} after ({signed(m.qty_pct)}), {m.weeks} weeks each side.{m.shop_pct !== null ? ` Sales in the whole shop: ${signed(m.shop_pct)}.` : ''}</div>
          </div>
        ))}
        {d.moves.length > 0 && d.not_measured > 0 && <p style={{ ...soft, marginTop: 8 }}>{d.not_measured} more could not be measured: too little time or too few sold on one side.</p>}
      </>}
    </div>
  )
}
