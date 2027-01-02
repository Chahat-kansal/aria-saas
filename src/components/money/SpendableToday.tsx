'use client'
/** M94 — "Spendable today" with its working, and money in and out. The figure is the same one the phone and Ask Aria give (lib/money). */
import { useState } from 'react'
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'
import { formatAuDate } from '@/lib/date-au'
import { dollars } from '@/lib/money/made'
import type { PhoneMoney } from '@/lib/money/load'
import { SOURCES, type Feed } from '@/lib/money/feed-shape'
import { TypedFigure } from './TypedFigure'

const dim = 'var(--text-secondary, rgba(255,255,255,0.6))', line = '1px solid rgba(255,255,255,0.07)', green = '#7FB897'
const box = { background: 'var(--bg-surface, #13131a)', border: line, borderRadius: 12, padding: 18, color: 'var(--text-primary, #E8EDE7)' } as const
const linkStyle = { color: green, fontSize: 13, fontWeight: 600, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', minHeight: 44, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit' } as const
const pick = { minHeight: 44, borderRadius: 8, border: '1px solid rgba(127,127,127,0.35)', background: 'var(--bg-base, #0d0d14)', color: 'inherit', padding: '0 10px', fontSize: 14, fontFamily: 'inherit', maxWidth: '100%' } as const
const row = { display: 'flex', justifyContent: 'space-between', gap: 12, padding: '9px 0', borderTop: line } as const
const fig = { fontSize: 14, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const

export function SpendableToday({ businessId }: { businessId: string }) {
  const r = useRead<PhoneMoney & { can_edit: boolean }>('/api/money/today?full=1&business_id=' + encodeURIComponent(businessId), { what: 'what you can spend' }), d = r.data
  if (!d) return r.refused ? null : <section style={{ ...box, minHeight: 120, fontSize: 14, color: dim }} aria-busy={r.loading}>{r.error ? <>Couldn’t work out what you can spend. <button type="button" style={linkStyle} onClick={() => void r.reload()}>Try again</button></> : 'Working out what you can spend…'}</section>
  const s = d.safe
  return (
    <section style={box} aria-label="Spendable today">
      <div style={{ fontSize: 13, color: dim }}>Spendable today</div>
      <div style={{ fontSize: s.amount === null ? 20 : 30, fontWeight: 700, lineHeight: 1.2, margin: '4px 0 10px', fontVariantNumeric: 'tabular-nums' }}>{s.amount === null ? 'Not known yet' : s.amount < 0 ? `Nothing: ${dollars(-s.amount)} short` : (s.at_most ? 'At most ' : '') + dollars(s.amount)}</div>
      {d.working.lines.map(l => (
        <div key={l.label} style={row}><div style={{ minWidth: 0 }}><div style={{ fontSize: 14 }}>{l.label}{l.label === 'In the bank' && d.cash?.as_of ? ', ' + formatAuDate(d.cash.as_of) : ''}</div><div style={{ fontSize: 12, color: dim, marginTop: 2 }}>{l.source}</div></div><div style={{ ...fig, color: l.amount === null ? dim : undefined }}>{l.amount === null ? 'Not known' : dollars(l.amount)}</div></div>
      ))}
      <div style={{ ...row, fontWeight: 700, fontSize: 15 }}><span>Left to spend</span><span style={fig}>{s.amount === null ? 'Not known' : dollars(s.amount)}</span></div>
      <p style={{ fontSize: 13, color: dim, margin: '8px 0 0' }}>Not in this figure: {d.working.missing.join('; ')}.</p>
      {d.cash?.from !== 'bank' && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 16px' }}><Link href="/dashboard/integrations#bank" style={linkStyle}>Connect your bank</Link>{d.can_edit && <TypedFigure businessId={businessId} field="cash" label={d.cash ? 'Update the balance' : 'Type your balance'} unit="dollars in the bank today" onSaved={r.reload} />}</div>}
      {d.can_edit && <div><a href={'/print/lender-pack?business_id=' + encodeURIComponent(businessId)} target="_blank" rel="noreferrer" style={linkStyle}>Figures for a bank or lender, to print</a></div>}
      {d.can_edit && <div><a href={'/print/trading-record?business_id=' + encodeURIComponent(businessId)} target="_blank" rel="noreferrer" style={linkStyle}>Sales record for a landlord, supplier or buyer</a></div>}
    </section>
  )
}

export function MoneyInOut({ businessId }: { businessId: string }) {
  const [days, setDays] = useState(30), [source, setSource] = useState(''), [outlet, setOutlet] = useState('')
  const r = useRead<Feed>('/api/money/feed?' + new URLSearchParams({ business_id: businessId, days: String(days), ...(source ? { source } : {}), ...(outlet ? { outlet } : {}) }), { what: 'money in and out' }), d = r.data
  // The list of shops stays while another answer is on its way.
  const [shops, setShops] = useState<Feed['outlets']>([])
  if (d && d.outlets.length !== shops.length) setShops(d.outlets)
  const name = (id: string | null) => shops.find(o => o.id === id)?.name
  return (
    <section style={box} aria-label="Money in and out">
      <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 10px' }}>Money in and out</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <select aria-label="How far back" style={pick} value={days} onChange={e => setDays(Number(e.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select>
        <select aria-label="Where from" style={pick} value={source} onChange={e => setSource(e.target.value)}><option value="">Everything</option>{SOURCES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        {shops.length > 1 && <select aria-label="Shop" style={pick} value={outlet} onChange={e => setOutlet(e.target.value)}><option value="">All shops</option>{shops.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select>}
      </div>
      {!d ? <p style={{ fontSize: 14, color: dim }} role="status">{r.error ? <>Couldn’t read this. <button type="button" style={linkStyle} onClick={() => void r.reload()}>Try again</button></> : 'Reading…'}</p> : <>
        <div style={{ margin: '12px 0', fontSize: 14, lineHeight: 1.6, fontVariantNumeric: 'tabular-nums' }}>
          {source !== 'bank' && <div>Recorded in Aria: <b>{dollars(d.recorded.in)}</b> in, <b>{dollars(d.recorded.out)}</b> out</div>}
          {(source === 'bank' || d.bank.in + d.bank.out > 0) && <div>Through your bank: <b>{dollars(d.bank.in)}</b> in, <b>{dollars(d.bank.out)}</b> out</div>}
          {!source && d.bank.in + d.bank.out > 0 && <div style={{ fontSize: 12, color: dim }}>Kept apart, because a card sale shows in both.</div>}
        </div>
        {d.rows.length === 0 && <p style={{ fontSize: 14, color: dim }}>Nothing recorded from {formatAuDate(d.from)} to {formatAuDate(d.to)}.</p>}
        {d.rows.map(x => (
          <div key={x.source + x.id} style={row}><div style={{ minWidth: 0 }}><div style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{x.label}</div><div style={{ fontSize: 12, color: dim, marginTop: 2 }}>{[formatAuDate(x.date), SOURCES.find(s => s.key === x.source)?.label, shops.length > 1 ? name(x.outlet_id) ?? 'No shop recorded' : null].filter(Boolean).join(', ')}</div></div><div style={{ ...fig, color: x.amount > 0 ? green : undefined }}>{x.amount > 0 ? '+' : ''}{dollars(x.amount)}</div></div>
        ))}
        {d.more > 0 && <p style={{ fontSize: 13, color: dim }}>{d.more} older {d.more === 1 ? 'line is' : 'lines are'} counted above and not listed. Pick a source or fewer days to see them.</p>}
        {d.no_shop > 0 && <p style={{ fontSize: 13, color: dim }}>{d.no_shop} {d.no_shop === 1 ? 'line has' : 'lines have'} no shop recorded, so {d.no_shop === 1 ? 'it is' : 'they are'} left out while one shop is picked.</p>}
        {d.notes.map(n => <p key={n} style={{ fontSize: 12, color: dim, margin: '6px 0 0' }}>{n}</p>)}
      </>}
    </section>
  )
}
