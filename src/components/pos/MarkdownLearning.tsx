'use client'
/** BEAT-THEM-1 — the lowest margin, what Aria would take off each item today and why, and how last night went. */
import { useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import { btn, C, field } from '@/components/accounts/kit'
import type { MarkdownProposal } from '@/lib/inventory/fresh'
import type { LastNight } from '@/lib/inventory/markdown-learning-rules'

interface Answer { floor_pct: number | null; proposals: MarkdownProposal[]; expiring: number; last_night: { date: string; items: LastNight[] }; owner: boolean }
const URL_ = '/api/pos/eod-markdown/learning', $ = (n: number) => (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2)
export function MarkdownLearning() {
  const { data, error, reload } = useRead<Answer>(URL_, { what: 'the markdown suggestions', every: 300_000 }), [floor, setFloor] = useState(''), [busy, setBusy] = useState(false), [said, setSaid] = useState('')
  const kept = data?.floor_pct; useEffect(() => { setFloor(kept == null ? '' : String(kept)) }, [kept])
  async function mark(m: MarkdownProposal) { setBusy(true); setSaid(''); const r = await saveFetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mark: m.product_id, pct: m.discount_pct }) }); setBusy(false); if (r.ok) { setSaid(`${m.name} is marked at ${m.discount_pct}% off. Aria watches how it sells.`); void reload() } }
  async function save(v: number | null) { setBusy(true); setSaid(''); const r = await saveFetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ floor_pct: v }) }); setBusy(false); if (r.ok) { setSaid(v === null ? 'Aria will use your own rules only.' : 'Saved.'); void reload() } }
  const p = { margin: '6px 0 0', fontSize: 15, lineHeight: 1.5 } as const, quiet = { ...p, fontSize: 14, color: C.muted } as const, h = { fontSize: 15, fontWeight: 700, margin: '18px 0 0' } as const
  if (!data) return <p style={{ ...quiet, marginBottom: 20 }}>{error ?? 'Loading…'}</p>
  const n = Number(floor), good = floor.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 90
  return (
    <section aria-label="What to take off" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: '16px 18px', marginBottom: 24, color: C.text }}>
      <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>The smallest discount that clears it</h2>
      <p style={quiet}>Aria looks at your last 90 days: what was marked down, what sold and what was thrown out. Nothing changes price by itself.</p>
      {data.owner ? <form onSubmit={e => { e.preventDefault(); if (good) void save(n) }} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginTop: 12 }}>
        <label style={{ fontSize: 14, flex: '1 1 220px' }}>Lowest margin you accept, in percent<input inputMode="decimal" value={floor} onChange={e => setFloor(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} placeholder="Not chosen yet" style={field} /></label>
        <button type="submit" disabled={busy || !good || n === data.floor_pct} style={btn(true)}>{busy ? 'Saving…' : 'Save'}</button>
        {data.floor_pct !== null && <button type="button" disabled={busy} style={btn()} onClick={() => void save(null)}>Use my rules only</button>}
      </form> : <p style={p}>{data.floor_pct === null ? 'The owner has not chosen a lowest margin yet.' : `Lowest margin: ${data.floor_pct}%.`}</p>}
      {said && <p role="status" style={p}>{said}</p>}
      <h3 style={h}>Today</h3>
      {data.proposals.length ? <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{data.proposals.map((m, i) => (
        <li key={m.product_id + i} style={{ padding: '10px 0', borderBottom: '1px solid ' + C.line }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 15 }}><b>{m.name}</b><span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{m.discount_pct > 0 ? <><b>{m.discount_pct}% off</b>, {$(m.marked_price)}</> : <b>{m.step?.do === 'rule' ? 'Wait' : 'Leave the price'}</b>}</span></div>
          <p style={{ ...quiet, marginTop: 3 }}>{m.step?.why ?? m.why}{m.step ? '' : m.basis !== 'rule' ? ` Your rule says ${m.rule_pct}%.` : ''}</p>
          {m.step && m.step.do !== 'rule' && m.discount_pct > 0 && m.basis !== 'rule' && <p style={{ ...quiet, marginTop: 2 }}>{m.why}</p>}
          {(m.step?.do === 'start' || m.step?.do === 'deepen') && <button type="button" disabled={busy} style={{ ...btn(true), marginTop: 8 }} onClick={() => void mark(m)}>{m.step.do === 'start' ? 'I marked it down' : `I took it to ${m.discount_pct}%`}</button>}</li>))}</ul>
        : <p style={quiet}>{data.expiring ? 'Items are close to their date, but none of your rules covers them today.' : 'Nothing with a recorded date is about to expire.'}</p>}
      <h3 style={h}>Last night</h3>
      {data.last_night.items.length ? <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{data.last_night.items.map(x => (
        <li key={x.product_id} style={{ padding: '10px 0', borderBottom: '1px solid ' + C.line, fontSize: 15 }}><b>{x.name}</b> at {x.pct}% off: {x.sold} sold for {$(x.taken)}, {x.wasted ? `${x.wasted} thrown out` : 'none recorded as thrown out'}. <span style={{ color: C.muted }}>{x.kept === null ? 'Its cost is not known.' : `${$(x.kept)} left after the cost.`}</span></li>))}</ul>
        : <p style={quiet}>Nothing was sold at a markdown last night.</p>}
    </section>
  )
}
