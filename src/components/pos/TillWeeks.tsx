'use client'
/** MS-WATCH (M129, M130) — on the Cashier report: what has changed at the till over weeks, with the sales behind it. Shown to the owner and a manager they allow; to anyone else it is not there. */
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'
import type { WeeksAnswer } from '@/lib/pos/till-weeks'

const soft = { color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.5, margin: '4px 0 0', overflowWrap: 'anywhere' } as const, tap = { minHeight: 44, lineHeight: '44px', fontSize: 14, cursor: 'pointer', color: 'var(--text-primary)' } as const
export default function TillWeeks({ hidden }: { /** Somebody else has entered their PIN on this till. */ hidden: boolean }) {
  const { data, error, reload } = useRead<WeeksAnswer>(hidden ? null : '/api/pos/reports/till-weeks', { quiet: true, what: 'what has changed at the till' })
  if (hidden || (!data && !error)) return null
  if (!data) return /Only the owner/.test(String(error)) ? null : <section style={{ marginBottom: 24 }}><p role="alert" style={soft}>{error} <button type="button" onClick={() => void reload()} style={{ ...tap, background: 'none', border: 'none', textDecoration: 'underline' }}>Try again</button></p></section>
  return (
    <section aria-label="Changes over weeks" style={{ marginBottom: 28, maxWidth: 760 }}>
      <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>Changes over weeks</h2>
      <p style={soft}>The last 4 weeks beside the 8 before. Only a clear change is here, and there are ordinary reasons for most: someone who cancels or refunds for the others, a busy offer, a new job. Discounts are the ones taken off a line at the till, the end-of-day markdown too. Promotions and rewards are not counted.</p>
      {data.facts.length === 0 && <p style={{ ...soft, color: 'var(--text-primary)', margin: '12px 0 0' }}>{data.recent_sales + data.past_sales === 0 ? 'There are no sales to look at yet.' : `No clear change in ${data.recent_sales.toLocaleString('en-AU')} sales.`}</p>}
      {data.facts.map(f => (
        <div key={(f.person ?? 'shop') + f.kind} style={{ borderTop: '1px solid var(--divider, rgba(128,128,128,.3))', marginTop: 14, paddingTop: 14 }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.4, overflowWrap: 'anywhere' }}>{f.head}</div>
          {f.lines.map(l => <p key={l} style={soft}>{l}</p>)}
          <p style={soft}>Each week, for every 100 sales: {f.weeks.map(w => (w === null ? '–' : String(w))).join(', ')}.{f.weeks.includes(null) ? ' – is a week with too few sales, or before it was written down.' : ''}</p>
          <details><summary style={tap}>{f.kind === 'no_sale' ? 'The times' : 'The sales'} behind this</summary>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{f.behind.map((b, i) => <li key={i} style={{ fontSize: 14, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{b.sale_id ? <Link href={'/pos/sales-history/' + b.sale_id} style={{ display: 'block', padding: '11px 0', lineHeight: 1.5, color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3 }}>{b.text}</Link> : <span style={{ display: 'block', padding: '8px 0', lineHeight: 1.5 }}>{b.text}</span>}</li>)}</ul>
            {f.more > 0 && <p style={soft}>And {f.more} more in the last 4 weeks.</p>}
          </details>
        </div>
      ))}
      {data.not_enough.map(n => <p key={n} style={{ ...soft, marginTop: 12 }}>{n}</p>)}
    </section>
  )
}
