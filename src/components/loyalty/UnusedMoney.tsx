'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useBusiness } from '@/components/providers/BusinessProvider'
import { TextPeople, type TextJob } from '@/components/marketing/TextPeople'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { venueDay } from '@/lib/ui/venue-time'
import type { Ages, Draft, Held } from '@/lib/loyalty/unused-money'

interface Answer { held: Held[]; count: number; total_cents: number; ages: Ages[]; reachable: number; text: string; last: Draft | null }
const aud = (c: number) => 'A$' + (c / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** MS-NOTICE (M30) — money customers paid ahead and have not spent. */
export default function UnusedMoney() {
  const tz = useBusiness()?.timezone, r = useRead<Answer>('/api/loyalty/unused'), d = r.data
  const [text, setText] = useState<string | null>(null), [all, setAll] = useState(false), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [job, setJob] = useState<TextJob | null>(null)
  const date = (iso: string | null) => (iso ? venueDay(iso, tz, { day: 'numeric', month: 'short', year: 'numeric' }) : 'not recorded')
  if (r.loading) return <p style={soft}>Reading the balances…</p>
  if (!d) return <div role="alert"><p style={{ fontSize: 15 }}>{r.error}</p><button type="button" style={plain} onClick={() => void r.reload()}>Try again</button></div>
  if (!d.count) return <p style={soft}>No customer has unspent prepaid money or a gift card with a balance.</p>
  const draft = async () => {
    setBusy(true); setSaid('')
    const res = await saveFetch('/api/loyalty/unused', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text ?? d.text }) })
    const j = await res.json().catch(() => null) as { id?: string; error?: string } | null
    setBusy(false)
    if (!res.ok || !j?.id) { setSaid(j?.error ?? 'The draft was not saved. Try again.'); return }
    setJob({ url: `/api/marketing/campaigns/${j.id}/send`, title: 'You still have money here' })
  }
  return (
    <div style={{ display: 'grid', gap: 24, maxWidth: 680 }}>
      {job && <TextPeople job={job} onClose={sent => { setJob(null); setSaid(sent ? '' : 'Nothing was sent. The draft is kept in Marketing.'); void r.reload() }} />}
      <div>
        <p style={{ margin: 0, fontSize: 30, fontWeight: 700 }}>{aud(d.total_cents)}</p>
        <p style={{ margin: '4px 0 0', fontSize: 15, lineHeight: 1.5 }}>paid ahead by customers and not spent yet, across {d.count.toLocaleString('en-AU')} {d.count === 1 ? 'balance' : 'balances'}.</p>
        <p style={soft}>This is your customers’ money, not income. You owe it to them until they spend it, and Aria never takes it back.</p>
      </div>
      <section aria-label="How old it is">
        <h2 style={h2}>How old it is</h2>
        {d.ages.map(a => <div key={a.label} style={row}><span>{a.label}</span><span style={{ textAlign: 'right' }}><b>{aud(a.cents)}</b> <span style={{ opacity: .7, fontSize: 13 }}>{a.count}</span></span></div>)}
      </section>
      <section aria-label="Whose it is">
        <h2 style={h2}>Whose it is</h2>
        {(all ? d.held : d.held.slice(0, 8)).map(h => (
          <div key={h.id} style={row}>
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              {h.customer_id ? <Link href={'/pos/customers/' + h.customer_id} style={{ color: 'inherit', fontWeight: 600 }}>{h.name ?? 'Customer with no name'}</Link> : <b>{h.name ?? 'Name not recorded'}</b>}
              <span style={{ ...soft, display: 'block', margin: 0 }}>{h.kind === 'prepaid' ? 'Prepaid' : `Gift card${h.ends ? ' ending ' + h.ends : ''}`}, since {date(h.since)}{h.last_used ? `. Last used ${date(h.last_used)}` : '. Never used'}</span>
              {h.past_date && <span style={{ ...soft, display: 'block', margin: 0 }}>The date on this card has passed, so the till refuses it. The money is still theirs: give them a new card for it.</span>}
            </span>
            <b style={{ whiteSpace: 'nowrap' }}>{aud(h.cents)}</b>
          </div>
        ))}
        {d.held.length > 8 && <button type="button" style={plain} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${d.held.length < d.count ? 'the largest ' + d.held.length : 'all ' + d.count}`}</button>}
      </section>
      <section aria-label="Remind them">
        <h2 style={h2}>Remind them</h2>
        {d.reachable > 0 ? <>
          <p style={{ ...soft, margin: '0 0 8px' }}>One text, with each person’s own amount. Only customers who agreed to texts get it. You see how many first, and nothing goes out until you send it.{d.last?.sent ? ` Last sent ${date(d.last.at)}.` : ''}</p>
          <textarea aria-label="The text" rows={4} maxLength={300} value={text ?? d.text} onChange={e => setText(e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(127,127,127,.4)', background: 'transparent', color: 'inherit', fontSize: 15, lineHeight: 1.5, fontFamily: 'inherit', resize: 'vertical' }} />
          <button type="button" disabled={busy} onClick={() => void draft()} style={{ ...plain, marginTop: 8, border: 'none', background: '#178260', color: '#fff' }}>{busy ? 'Saving…' : 'See who would get it'}</button>
        </> : <p style={{ ...soft, margin: 0 }}>None of this money is tied to a customer on file, so there is nobody to text. Gift cards are usually given to somebody else.</p>}
        {said && <p role="status" style={{ fontSize: 15, lineHeight: 1.5 }}>{said}</p>}
      </section>
    </div>
  )
}
const soft = { fontSize: 14, lineHeight: 1.5, opacity: .78, margin: '8px 0 0' } as const
const h2 = { margin: '0 0 4px', fontSize: 17, fontWeight: 700 } as const
const row = { display: 'flex', justifyContent: 'space-between', gap: 16, padding: '12px 0', borderBottom: '1px solid rgba(127,127,127,.22)', fontSize: 15, lineHeight: 1.45 } as const
const plain = { minHeight: 44, padding: '0 16px', borderRadius: 10, border: '1px solid rgba(127,127,127,.4)', background: 'transparent', color: 'inherit', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' } as const
