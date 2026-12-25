'use client'
/** Today's online orders as bags on the counter. Tapping a bag goes to its order below. */
export default function OrderBags({ orders }: { orders: Array<{ id: string; name: string; status: string; label: string }> }) {
  const go = (id: string) => { const e = document.getElementById('order-' + id); e?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); e?.focus({ preventScroll: true }) }
  return (
    <div className="sp-counter" data-own=""><ul>{orders.map((o, i) => { const first = (o.name || 'No name').split(' ')[0]; return (
      <li key={o.id}><button type="button" onClick={() => go(o.id)} aria-label={`${o.name || 'No name'}, ${o.label}`}>
        <svg aria-hidden viewBox="0 0 106 160" width="106" height="160"><path d="M34 26c0-26 38-26 38 0" fill="none" stroke="#8E6530" strokeWidth="4" /><path d="M6 24h94v136H6z" fill={['#B98149', '#C99A5B', '#A9743D'][i % 3]} /><path d="M6 24l10 14 10-14 10 14 10-14 10 14 10-14 10 14 10-14 10 14 4-14z" fill="#00000022" /></svg>
        <span><b>{first}</b><em data-s={o.status}>{o.label}</em></span>
      </button></li>) })}</ul></div>
  )
}
