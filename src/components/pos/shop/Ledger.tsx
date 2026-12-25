'use client'
/** The reports page as the shop's own newspaper: Aria's briefing is the lead story, the reports are its sections. */
import Link from 'next/link'

export default function Ledger({ shop, cards, bullets, loading, error, updated, onRetry }: { shop: string; cards: Array<{ label: string; desc: string; href: string }>; bullets: string[] | null; loading: boolean; error: boolean; updated: string | null; onRetry: () => void }) {
  const [lead, ...rest] = bullets ?? []
  return (
    <article className="sp-ledger" data-own="">
      <p><span>{new Date().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}</span><span>{updated ? 'Updated ' + updated : ''}</span></p>
      <h1>The Daily Ledger</h1><p><span>{shop}</span><span>Everything Aria sees in your business</span></p>
      <section aria-label="Aria's daily briefing">
        {loading ? <h2 role="status">Aria is writing today’s story…</h2> : error ? <><h2>Today’s story could not be written</h2><button type="button" onClick={onRetry}>Try again</button></> : lead ? <><h2 data-long={lead.length > 70 || undefined}>{lead}</h2>{rest.length > 0 && <div>{rest.map((b, i) => <p key={i}>{b}</p>)}</div>}</> : <h2>Nothing to report yet today</h2>}
      </section>
      <nav aria-label="Reports">{cards.map(c => <Link key={c.href} href={c.href}><b>{c.label}</b><span>{c.desc}</span></Link>)}</nav>
    </article>
  )
}
