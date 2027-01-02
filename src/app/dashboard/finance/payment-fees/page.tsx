'use client'
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { formatAuDate } from '@/lib/date-au'
import { useBusiness } from '@/components/providers/BusinessProvider'
import DateRangePicker, { presetRange, rangeYmd, type DateRange } from '@/components/reports/DateRangePicker'
import { estimate, PUBLISHED, type PaymentFees, type WayRow } from '@/lib/money/payment-fees'

/** MB11 — what taking payments costs, for each way people pay. A fee nobody recorded is "not known", with how to find out. */
type Answer = PaymentFees & { from: string; to: string; stripe: 'not_connected' | 'not_asked' | 'asked' | 'failed'; notes: string[] }
const money = (c: number) => '$' + (c / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const line = '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)', dim: React.CSSProperties = { fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }
const field: React.CSSProperties = { minHeight: 44, padding: '8px 12px', borderRadius: 10, border: line, background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 16, fontFamily: 'inherit' }, btn: React.CSSProperties = { ...field, fontSize: 14, fontWeight: 600, cursor: 'pointer' }

export default function PaymentFeesPage() {
  const tz = (useBusiness() as { timezone?: string | null } | null)?.timezone
  const [range, setRange] = useState<DateRange>(() => ({ ...presetRange('Last Month', tz), preset: 'Last Month' })), [ask, setAsk] = useState(false), [who, setWho] = useState('')
  const url = `/api/money/payment-fees?from=${rangeYmd(range.from)}&to=${rangeYmd(range.to)}${ask ? '&ask_stripe=1' : ''}`
  const r = useRead<Answer>(url, { what: 'your payments', quiet: true }), d = r.data, card = d?.rows.find(x => x.way === 'card'), pub = PUBLISHED.find(p => p.id === who)
  const guess = card && !card.fee.known && who ? estimate(who, card.taken_cents, card.payments) : null
  return (
    <div style={{ padding: '20px 16px 48px', maxWidth: 860, color: 'var(--text-primary)' }}>
      <a href="/dashboard/finance" style={{ ...dim, display: 'inline-flex', minHeight: 44, alignItems: 'center' }}>Finance</a>
      <h1 style={{ color: 'var(--text-primary)', fontSize: 24, fontWeight: 700, margin: '0 0 4px' }}>What taking payments costs</h1>
      <p style={{ ...dim, marginBottom: 16 }}>For each way people pay you. A fee is only shown when one of your records has it.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
        <DateRangePicker value={range} onChange={x => { setRange(x); setAsk(false) }} />
        {(d?.stripe === 'not_asked' || d?.stripe === 'failed') && <button style={btn} onClick={() => (ask ? void r.reload() : setAsk(true))}>Ask Stripe</button>}
      </div>
      {r.error && !d && <div role="alert"><p style={{ ...dim, color: 'var(--text-primary)' }}>{r.error}</p><button style={{ ...btn, marginTop: 8 }} onClick={() => void r.reload()}>Try again</button></div>}
      {!d && !r.error && <div aria-busy="true" aria-label="Adding it up" style={{ height: 200, borderRadius: 12, background: 'var(--bg-surface)' }} />}
      {d && d.rows.length === 0 && <p style={dim}>No payments in these dates.</p>}
      {d && d.rows.length > 0 && <>
        <p style={{ fontSize: 16, margin: '0 0 12px', lineHeight: 1.5, color: 'var(--text-primary)' }} role="status">{d.known_cents > 0 ? <><b>{money(d.known_cents)}</b> in fees on record{d.unknown.length > 0 && `. Not known yet: ${d.unknown.join(' and ').toLowerCase()}`}.</> : d.unknown.length > 0 ? 'What you paid in card fees is not on record yet.' : 'No card payments in these dates.'}</p>
        <div data-testid="fee-rows">{d.rows.map(x => <Row key={x.way} x={x} />)}</div>
        {d.notes.map(n => <p key={n} style={{ ...dim, marginTop: 10 }}>{n}</p>)}
        {card && !card.fee.known && card.taken_cents > 0 && <section style={{ marginTop: 24 }}>
          <h2 style={{ color: 'var(--text-primary)', fontSize: 16, fontWeight: 700, margin: '0 0 6px' }}>While the real fee is not known</h2>
          <label style={dim}>Who is your card machine with?<select value={who} onChange={e => setWho(e.target.value)} style={{ ...field, display: 'block', marginTop: 6, maxWidth: '100%' }}><option value="">Choose</option>{PUBLISHED.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}<option value="else">Somebody else, or a bank</option></select></label>
          {guess != null && pub && <p style={{ fontSize: 15, lineHeight: 1.5, margin: '12px 0 0', color: 'var(--text-primary)' }} data-testid="fee-estimate">Estimate: about <b>{money(guess)}</b>. This is {pub.name}&apos;s published price ({pub.pct}%{pub.cents ? ` and ${pub.cents} cents a payment` : ''}, {pub.for}) on {money(card.taken_cents)}, not what you were charged. Your own rate may be different. <a href={pub.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>{pub.name} prices</a>, read {pub.read_on}.</p>}
          {who === 'else' && <p style={{ ...dim, marginTop: 12 }}>Banks and most other companies set a price for each shop, so there is no honest estimate. The fee is on your monthly merchant statement.</p>}
        </section>}
        {(d.lines.length > 0 || d.not_added.length > 0) && <section style={{ marginTop: 24 }}>
          <h2 style={{ color: 'var(--text-primary)', fontSize: 16, fontWeight: 700, margin: '0 0 4px' }}>Where the card fee comes from</h2>
          <p style={dim}>Found by the words on each line. Check they are all card fees.</p>
          {d.lines.map((l, i) => <p key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', margin: 0, borderBottom: line, fontSize: 14 }}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{formatAuDate(l.on)}, {l.what}</span><span style={{ whiteSpace: 'nowrap' }}>{money(l.cents)}</span></p>)}
          {d.not_added.length > 0 && <p style={{ ...dim, marginTop: 10 }}>You also typed in {d.not_added.map(l => `${l.what} (${money(l.cents)})`).join(', ')}. {d.not_added.length === 1 ? 'It is' : 'They are'} not added, because the bank feed has the fee already.</p>}
        </section>}
      </>}
    </div>
  )
}

function Row({ x }: { x: WayRow }) {
  return (
    <div style={{ padding: '14px 0', borderBottom: line }} data-way={x.way}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}><span style={{ fontSize: 15, fontWeight: 600 }}>{x.label}</span><span style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{x.fee.known ? money(x.fee.cents) : x.way === 'cash' || x.way === 'gift_card' ? 'No fee on record' : 'Not known'}</span></div>
      <p style={dim}>{x.payments > 0 ? `${money(x.taken_cents)} in ${x.payments} ${x.payments === 1 ? 'payment' : 'payments'}. ` : ''}{x.fee.known ? `From ${x.fee.from}${x.pct != null ? `: ${x.pct}% of ${x.fee.on_cents != null && x.fee.on_cents !== x.taken_cents ? `the ${money(x.fee.on_cents)} ${x.fee.from} took` : 'what was taken'}` : ''}.` : <>{x.fee.why} {x.fee.how} {x.fee.href && <a href={x.fee.href} style={{ color: 'inherit', textDecoration: 'underline', display: 'inline-flex', minHeight: 24, alignItems: 'center' }}>Open it</a>}</>}</p>
    </div>
  )
}
