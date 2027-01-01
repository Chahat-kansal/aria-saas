'use client'
/** MS-MONEY — "Made today" on Home and on Cash flow. One read, one set of sums (lib/money): Ask Aria and the phone give the same figure. */
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'
import { formatAuDate } from '@/lib/date-au'
import { dollars, type Made } from '@/lib/money/made'
import type { MoneyView } from '@/lib/money/load'
import { TypedFigure } from './TypedFigure'

const dim = 'var(--text-secondary, rgba(255,255,255,0.6))', line = '1px solid rgba(255,255,255,0.07)', green = '#7FB897', amber = '#F59E0B'
const linkStyle = { color: green, fontSize: 13, fontWeight: 600, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', minHeight: 44 } as const

export function Sums({ made, minus = '#F87171', soft = dim, rule = line }: { made: Made; minus?: string; soft?: string; rule?: string }) {
  return (
    <div>
      {made.lines.map(l => (
        <div key={l.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '9px 0', borderTop: rule }}>
          <div style={{ minWidth: 0 }}><div style={{ fontSize: 14 }}>{l.label}</div><div style={{ fontSize: 12, color: soft, marginTop: 2 }}>{l.source}</div></div>
          <div style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: l.amount === null ? soft : l.amount < 0 ? minus : undefined }}>{l.amount === null ? 'Not known' : dollars(l.amount)}</div>
        </div>
      ))}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderTop: rule, fontWeight: 700, fontSize: 15 }}><span>{made.key === 'shop' ? 'Left before monthly costs' : 'Made'}</span><span style={{ textAlign: 'right' }}>{made.headline}</span></div>
      {made.notes.map(n => <p key={n} style={{ fontSize: 12, color: soft, margin: '4px 0 0' }}>{n}</p>)}
    </div>
  )
}

export function MadeTodayCard({ businessId, open: startOpen = false, background = '#13131a' }: { businessId: string; open?: boolean; background?: string }) {
  const read = useRead<MoneyView & { can_edit: boolean }>('/api/money/today?business_id=' + encodeURIComponent(businessId), { what: 'what you made today', every: 5 * 60_000 }), d = read.data
  const [open, setOpen] = useState(startOpen), box = useRef<HTMLElement>(null), ready = !!d
  useEffect(() => { if (ready && window.location.hash === '#money') { setOpen(true); box.current?.scrollIntoView() } }, [ready])
  const frame = { background, border: line, borderRadius: 12, padding: 18, color: 'var(--text-primary, #E8EDE7)' } as const
  if (read.error && !d) return read.refused ? null : <section style={frame}><p style={{ margin: 0, fontSize: 14 }}>Couldn’t work out what you made today. <button type="button" onClick={() => void read.reload()} style={{ ...linkStyle, background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>Try again</button></p></section>
  if (!d) return <section style={{ ...frame, minHeight: 150, color: dim, fontSize: 14 }} aria-busy="true">Adding up today…</section>
  const t = d.today, before = [d.yesterday, d.last_week, d.week]
  return (
    <section ref={box} id="money" style={{ ...frame, scrollMarginTop: 80 }} aria-label="Made today">
      <div style={{ fontSize: 13, color: dim }}>Made today, so far{d.day_words ? ` (${d.day_words})` : ''}</div>
      <div style={{ fontSize: t.certain === 'not_known' ? 20 : 30, fontWeight: 700, lineHeight: 1.2, marginTop: 4, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{t.headline}</div>
      <p style={{ fontSize: 13, color: dim, margin: '6px 0 0' }}>From {dollars(t.takings - t.refunds)} in sales, less GST, what the goods cost, wages and today’s share of your monthly costs.{d.day_note ? ' ' + d.day_note : ''}</p>
      {t.missing.length > 0 && <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>{t.missing.map(m => (
        <li key={m.key + m.real_is} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, borderTop: line, paddingTop: 6, marginTop: 6 }}>
          <span style={{ fontSize: 13, flex: '1 1 220px', minWidth: 0 }}><span style={{ color: amber, fontWeight: 600 }}>Missing: </span>{m.says}</span>
          {m.fix && m.key !== 'fees' && <Link href={m.fix.href} style={linkStyle}>{m.fix.label}</Link>}
          {m.key === 'fees' && d.can_edit && <TypedFigure businessId={businessId} field="card_fee_pct" label={m.fix!.label} unit="% of each card sale" onSaved={read.reload} />}
        </li>))}</ul>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginTop: 14, borderTop: line, paddingTop: 12 }}>
        {before.map(p => <div key={p.key} style={{ minWidth: 0 }}><div style={{ fontSize: 12, color: dim }}>{p.label}</div><div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>{p.headline}</div></div>)}
        <div style={{ minWidth: 0 }}><div style={{ fontSize: 12, color: dim }}>How long your cash lasts</div><div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>{d.cash_days.days === null ? 'Not known yet' : (d.cash_days.at_most ? 'At most ' : '') + d.cash_days.days + (d.cash_days.days === 1 ? ' day' : ' days')}</div></div>
      </div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ ...linkStyle, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}>{open ? 'Hide the sums' : 'Show the sums'}</button>
      {open && <>
        <Sums made={t} />
        {d.shops.map(s => <details key={s.name} style={{ borderTop: line }}><summary style={{ cursor: 'pointer', fontSize: 14, padding: '12px 0', minHeight: 44 }}>{s.name}: {s.today.headline} before monthly costs</summary><Sums made={s.today} /></details>)}
        <div style={{ borderTop: line, paddingTop: 10, marginTop: 8 }}>
          <p style={{ fontSize: 13, margin: 0 }}>{d.cash ? `${dollars(d.cash.balance)} ${d.cash.from === 'bank' ? 'in your connected bank' : 'in the bank, as you typed it'}${d.cash.as_of ? ' on ' + formatAuDate(d.cash.as_of) : ''}. ` : ''}{d.cash_days.says}</p>
          {d.cash?.from !== 'bank' && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 16px' }}>
            <Link href="/dashboard/integrations#bank" style={linkStyle}>Connect your bank</Link>
            {d.can_edit && <TypedFigure businessId={businessId} field="cash" label={d.cash ? 'Update the balance' : 'Type your balance'} unit="dollars in the bank today" onSaved={read.reload} />}
          </div>}
          {d.card_fee_pct !== null && d.can_edit && <TypedFigure businessId={businessId} field="card_fee_pct" label={`Card fee ${d.card_fee_pct}%. Change it`} unit="% of each card sale" onSaved={read.reload} />}
        </div>
      </>}
    </section>
  )
}
