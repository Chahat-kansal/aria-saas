'use client'
/** MS-MONEY (M187) — the phone's Money page: takings, made today, bills due, super to keep aside, and what is safe to spend once the balance is known. */
import Link from 'next/link'
import { useOwnerBusiness } from '../OwnerBusinessContext'
import { BORDER, INK, SUBTEXT } from '@/app/owner/theme'
import { formatAuDate } from '@/lib/date-au'
import { dollars } from '@/lib/money/made'
import { Sums } from '@/components/money/MadeTodayCard'
import { TypedFigure } from '@/components/money/TypedFigure'
import { usePhoneMoney } from '@/components/owner-app/MoneyCard'

const box = { background: '#fff', border: '1px solid ' + BORDER, borderRadius: 16, padding: 16, marginTop: 14, color: INK } as const
const big = { fontWeight: 700, fontSize: 24, lineHeight: 1.25, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' } as const
const small = { fontSize: 13, color: SUBTEXT, margin: '4px 0 0', lineHeight: 1.5 } as const
const row = { display: 'flex', justifyContent: 'space-between', gap: 12, padding: '9px 0', borderTop: '1px solid ' + BORDER, fontSize: 14 } as const
const link = { display: 'inline-flex', alignItems: 'center', minHeight: 44, color: INK, fontWeight: 600, fontSize: 14, textDecoration: 'underline' } as const
const Head = ({ children }: { children: React.ReactNode }) => <h2 style={{ fontSize: 14, fontWeight: 600, color: SUBTEXT, margin: '0 0 4px' }}>{children}</h2>

export default function OwnerMoneyPage() {
  const business = useOwnerBusiness(), { data: d, load } = usePhoneMoney(business.id, true)
  const top = <Link href={'/owner/' + business.slug} style={{ ...link, textDecoration: 'none' }}>Back to Today</Link>
  if (d === null) return <div style={{ padding: 20, color: SUBTEXT, fontSize: 14 }}>{top}<p>Adding up…</p></div>
  if (d === 'failed') return <div style={{ padding: 20, color: INK, fontSize: 14 }}>{top}<p>Couldn’t read your money just now.</p><button type="button" onClick={() => void load()} style={{ ...link, background: 'none', border: 'none', padding: 0, fontFamily: 'inherit', cursor: 'pointer' }}>Try again</button></div>
  const t = d.today, late = d.bills.filter(b => b.late).length
  return (
    <div style={{ padding: '12px 20px 28px', color: INK }}>
      {top}
      <h1 style={{ fontSize: 28, fontWeight: 700, margin: '4px 0 0' }}>Money</h1>

      <section style={box}><Head>Takings today{d.day_words ? ` (${d.day_words})` : ''}</Head><div style={big}>{dollars(t.takings - t.refunds)}</div>
        <p style={small}>{t.transactions} {t.transactions === 1 ? 'sale' : 'sales'}{t.refunds > 0 ? `, less ${dollars(t.refunds)} refunded` : ''}. Includes GST.{d.day_note ? ' ' + d.day_note : ''}</p></section>

      <section style={box}><Head>Made today, so far{d.day_words ? ` (${d.day_words})` : ''}</Head><div style={{ ...big, fontSize: t.certain === 'not_known' ? 18 : 24 }}>{t.headline}</div>
        {t.missing.map(m => <div key={m.key + m.real_is} style={{ borderTop: '1px solid ' + BORDER, marginTop: 8, paddingTop: 8 }}><p style={{ ...small, margin: 0, color: INK }}>{m.says}</p>
          {m.key === 'fees' ? d.can_edit && <TypedFigure businessId={business.id} field="card_fee_pct" label={m.fix!.label} unit="% of each card sale" onSaved={load} accent={INK} /> : m.fix && <Link href={m.fix.href} style={link}>{m.fix.label}</Link>}</div>)}
        <details style={{ marginTop: 8 }}><summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 600, minHeight: 44, display: 'list-item', paddingTop: 10 }}>Show the sums</summary><Sums made={t} minus="#b91c1c" soft={SUBTEXT} rule={'1px solid ' + BORDER} /></details>
        {[d.yesterday, d.last_week, d.week].map(p => <div key={p.key} style={row}><span style={{ color: SUBTEXT }}>{p.label}</span><span style={{ fontWeight: 600, textAlign: 'right' }}>{p.headline}</span></div>)}
        {d.shops.map(s => <div key={s.name} style={row}><span style={{ color: SUBTEXT }}>{s.name}, before monthly costs</span><span style={{ fontWeight: 600, textAlign: 'right' }}>{s.today.headline}</span></div>)}
      </section>

      <section style={box}><Head>Bills due in the next 14 days</Head><div style={big}>{dollars(d.parts.bills_due)}</div>
        <p style={small}>{d.bills.length === 0 ? 'No unpaid supplier bills with a due date in that time.' : `${d.bills.length} unpaid${late ? `, ${late} already late` : ''}.`}{d.parts.bills_no_date > 0 ? ` ${d.parts.bills_no_date} more ${d.parts.bills_no_date === 1 ? 'has' : 'have'} no due date and ${d.parts.bills_no_date === 1 ? 'is' : 'are'} not in this.` : ''}</p>
        {d.bills.slice(0, 8).map((b, i) => <div key={i} style={row}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{b.supplier}<span style={{ display: 'block', fontSize: 13, color: b.late ? '#b91c1c' : SUBTEXT }}>{b.late ? 'Was due ' : 'Due '}{formatAuDate(b.due)}</span></span><span style={{ fontWeight: 600 }}>{dollars(b.amount)}</span></div>)}
        {d.bills.length > 8 && <p style={small}>And {d.bills.length - 8} more.</p>}</section>

      <section style={box}><Head>Super to keep aside</Head><div style={big}>{dollars(d.super_aside)}</div>
        <p style={small}>For pay already worked and the shifts left this week.{d.super_next ? ` Next: ${dollars(d.super_next.cents / 100)} has to reach the funds by ${formatAuDate(d.super_next.due)}.` : ''}{d.parts.super_unknown.length ? ` Not counted, no pay rate: ${d.parts.super_unknown.join(', ')}.` : ''}</p></section>

      <section style={box}><Head>Safe to spend</Head><div style={{ ...big, fontSize: d.safe.amount === null ? 18 : 24 }}>{d.safe.amount === null ? 'Not known yet' : (d.safe.at_most ? 'At most ' : '') + dollars(Math.max(0, d.safe.amount))}</div>
        <p style={small}>{d.safe.says}</p>
        {d.cash && <><div style={{ ...row, marginTop: 8 }}><span style={{ color: SUBTEXT }}>{d.cash.from === 'bank' ? 'In your connected bank' : 'In the bank, as you typed it'}{d.cash.as_of ? ', ' + formatAuDate(d.cash.as_of) : ''}</span><span style={{ fontWeight: 600 }}>{dollars(d.cash.balance)}</span></div>
          <div style={row}><span style={{ color: SUBTEXT }}>Wages worked and not paid yet</span><span style={{ fontWeight: 600 }}>{dollars(-(d.parts.wages_unpaid + d.parts.pay_approved_unpaid))}</span></div>
          {d.parts.gst && !d.parts.gst.not_registered && <div style={row}><span style={{ color: SUBTEXT }}>GST on your sales, to set aside</span><span style={{ fontWeight: 600 }}>{dollars(-d.parts.gst.total)}</span></div>}</>}
        <p style={small}>Your cash: {d.cash_days.says}</p>
        {d.cash?.from !== 'bank' && <div style={{ display: 'flex', gap: '0 18px', flexWrap: 'wrap', alignItems: 'center' }}><Link href="/dashboard/integrations#bank" style={link}>Connect your bank</Link>{d.can_edit && <TypedFigure businessId={business.id} field="cash" label={d.cash ? 'Update the balance' : 'Type your balance'} unit="dollars in the bank today" onSaved={load} accent={INK} />}</div>}</section>
    </div>
  )
}
