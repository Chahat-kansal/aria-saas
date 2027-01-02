'use client'
/** BEAT-THEM-1 — real shops like yours. First exactly what would be shared, then a yes; after that the group, once it is big enough. */
import { useState } from 'react'
import Link from 'next/link'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import { btn, C } from '@/components/accounts/kit'
import type { PeerAnswer } from '@/lib/aria/similar/peers'
import { MIN_PEERS, type PeerLine } from '@/lib/aria/similar/peers-rules'

const URL_ = '/api/aria/similar/peers', fig = (n: number, unit: '%' | '$') => (unit === '$' ? '$' + n : n + '%')
function Bar({ l }: { l: PeerLine }) {
  const top = Math.max(l.high, l.yours ?? 0, 1) * 1.25, at = (n: number) => Math.min(100, (n / top) * 100) + '%'
  return (
    <div aria-hidden style={{ position: 'relative', height: 34, margin: '10px 0 4px' }}>
      <div style={{ position: 'absolute', top: 13, left: 0, right: 0, height: 8, borderRadius: 4, background: C.line }} />
      <div style={{ position: 'absolute', top: 13, height: 8, borderRadius: 4, background: C.green, left: at(l.low), width: ((l.high - l.low) / top) * 100 + '%', minWidth: 4 }} />
      {l.yours !== null && <div style={{ position: 'absolute', top: 4, left: at(l.yours), width: 6, height: 26, marginLeft: -3, borderRadius: 3, background: C.text }} />}
    </div>
  )
}
export function PeerPanel() {
  const { data, error, reload } = useRead<PeerAnswer>(URL_, { what: 'shops like yours', quiet: true }), [busy, setBusy] = useState(false)
  const p = { margin: '6px 0 0', fontSize: 15, lineHeight: 1.5 } as const, quiet = { ...p, fontSize: 14, color: C.muted } as const
  async function set(on: boolean) { setBusy(true); const r = await saveFetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) }); setBusy(false); if (r.ok) void reload() }
  if (!data) return error ? <p role="alert" style={{ ...quiet, marginTop: 20 }}>{error}</p> : null
  const g = data.gives, gives = [g.goods !== null && `cost of what you sell: ${g.goods}% of sales`, g.labour !== null && `wages: ${g.labour}% of sales`, g.rent !== null && `rent: ${g.rent}% of sales`, g.basket !== null && `average sale: $${g.basket}`].filter((x): x is string => !!x)
  return (
    <section aria-label="Real shops like yours" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 16, marginTop: 20, color: C.text }}>
      <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>Real shops like yours</h2>
      {!data.on ? <>
        <p style={p}>See how you compare with other {data.plural ?? 'shops'} on Aria. To see them, you share these figures about your own shop, rounded and without your name:</p>
        {gives.length ? <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 15, lineHeight: 1.7 }}>{gives.map(x => <li key={x}>{x}</li>)}</ul> : <p style={quiet}>There is nothing to share yet. This needs 28 days of sales.</p>}
        <p style={quiet}>They are worked out again each week. Nothing is shown to anyone until at least {MIN_PEERS + 1} different owners are in the group. Stop at any time and your figures are deleted.</p>
        {data.owner ? <button type="button" disabled={busy || !gives.length || !data.group} style={{ ...btn(true), marginTop: 12 }} onClick={() => void set(true)}>{busy ? 'One moment…' : 'Share and compare'}</button> : <p style={p}>Only the owner can turn this on.</p>}
      </> : <>
        {data.lines.length === 0 ? <p style={p}>{data.shops < MIN_PEERS ? `You are in. ${data.shops === 0 ? 'No other owner has' : data.shops === 1 ? '1 other owner has' : `${data.shops} other owners have`} joined your group so far. Comparisons show at ${MIN_PEERS}.` : 'Your group is big enough, but too few of them have the same figures to compare yet.'} Until then, the tax office ranges above are your guide.</p> : data.lines.map(l => (
          <div key={l.key} style={{ borderTop: '1px solid ' + C.line, padding: '12px 0 4px', marginTop: 12 }}>
            <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{l.title}</h3>
            <p style={{ ...p, marginTop: 2 }}>{l.yours === null ? 'Yours: unknown' : <><b style={{ fontSize: 24 }}>{fig(l.yours, l.unit)}</b>{l.unit === '%' ? ' of sales' : ''}</>}</p>
            <Bar l={l} /><p style={quiet}>{l.says} Half are between {fig(l.low, l.unit)} and {fig(l.high, l.unit)}, with {fig(l.middle, l.unit)} in the middle.</p>
            {l.yours !== null && (l.yours > l.high || l.yours < l.low) && <Link href={'/dashboard/ask-aria?q=' + encodeURIComponent(l.ask)} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 15, fontWeight: 600, color: 'inherit' }}>Ask Aria for one change to approve</Link>}
          </div>))}
        {gives.length > 0 && <p style={{ ...quiet, marginTop: 14 }}>You share: {gives.join(', ')}.</p>}
        {data.owner && <button type="button" disabled={busy} style={{ ...btn(), marginTop: 10 }} onClick={() => void set(false)}>{busy ? 'One moment…' : 'Stop sharing and delete my figures'}</button>}
      </>}
    </section>
  )
}
