'use client'
/** MS-MONEY (M109) — when to chase, the exact words, who is next, and a stop for any customer. Off until the owner has seen each text filled in. */
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { formatAuDate } from '@/lib/date-au'
import type { ChaseView } from '@/lib/invoices/chase-store'

const card = { background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 12, padding: 16, color: 'var(--text-primary)' } as const
const small = { fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '4px 0 0' } as const
const plain = { minHeight: 44, background: 'none', border: 'none', padding: 0, color: '#7FB897', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } as const
const solid = { minHeight: 44, padding: '0 18px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } as const
const field = { background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--divider)', borderRadius: 8, fontSize: 16, fontFamily: 'inherit', padding: '10px 12px' } as const

export function InvoiceChase({ businessId }: { businessId: string }) {
  const url = '/api/invoices/chase', read = useRead<ChaseView>(url + '?business_id=' + encodeURIComponent(businessId), { what: 'your invoice chasing', quiet: true }), d = read.data
  const [open, setOpen] = useState(false), [edit, setEdit] = useState<{ days: string[]; texts: string[] } | null>(null), [seen, setSeen] = useState<ChaseView | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function send(body: Record<string, unknown>): Promise<ChaseView | null> {
    setBusy(true); setError('')
    const r = await saveFetch(url, { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, ...body }) }), a = await r.json().catch(() => ({})) as ChaseView & { error?: string }
    setBusy(false); if (!r.ok) { setError(a.error ?? 'That was not saved. Try again.'); return null }
    return a
  }
  const act = async (body: Record<string, unknown>) => { if (await send(body)) await read.reload() }
  if (!d) return read.error && !read.refused ? <section style={card}><p style={{ margin: 0, fontSize: 14 }}>Couldn’t read your invoice chasing. <button type="button" style={plain} onClick={() => void read.reload()}>Try again</button></p></section> : null
  const plan = edit ?? { days: d.days.map(String), texts: d.texts }, numbers = plan.days.map(Number), change = (p: typeof plan) => { setEdit(p); setSeen(null); setError('') }
  async function look() { const v = await send({ action: 'preview', days: numbers, texts: plan.texts }); if (v) { if (v.problem) setError(v.problem); else setSeen(v) } }
  async function on() { if (seen && await send({ action: 'on', days: seen.days, texts: seen.texts, print: seen.print })) { setEdit(null); setSeen(null); await read.reload() } }
  const stopped = (k: string) => d.stopped.includes(k), people = [...new Map(d.next.map(n => [n.customer, n])).values()]
  return (
    <section style={card} aria-label="Chase overdue invoices">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '4px 16px' }}>
        <div style={{ minWidth: 0 }}><h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Chase overdue invoices: {d.on ? 'on' : 'off'}</h2>
          <p style={small}>{d.on ? `Texts go ${d.days.join(', ')} days after the due date, 9 am to 6 pm, never on Sundays or public holidays. They stop when the invoice is paid.` : 'Aria can text or email customers who are late. Nothing goes until you have read each text and turned it on.'}</p></div>
        <button type="button" style={plain} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : d.on ? 'See or change' : 'Set it up'}</button>
      </div>
      {open && <div style={{ marginTop: 12 }}>
        {plan.texts.map((t, i) => <div key={i} style={{ borderTop: '1px solid var(--divider)', padding: '12px 0' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: 8 }}><input inputMode="numeric" value={plan.days[i]} onChange={e => change({ ...plan, days: plan.days.map((x, j) => (j === i ? e.target.value.replace(/\D/g, '').slice(0, 3) : x)) })} style={{ ...field, width: 64, minHeight: 44 }} /> days after it was due</label>
          <textarea aria-label={`Text ${i + 1}`} value={t} rows={6} onChange={e => change({ ...plan, texts: plan.texts.map((x, j) => (j === i ? e.target.value : x)) })} style={{ ...field, width: '100%', boxSizing: 'border-box', lineHeight: 1.5, resize: 'vertical' }} />
          {plan.texts.length > 1 && <button type="button" style={plain} onClick={() => change({ days: plan.days.filter((_, j) => j !== i), texts: plan.texts.filter((_, j) => j !== i) })}>Remove this text</button>}
        </div>)}
        <p style={small}>Aria fills in {'{name}, {invoice}, {amount}, {due}, {link} and {business}'}.</p>
        {plan.texts.length < 5 && <button type="button" style={plain} onClick={() => change({ days: [...plan.days, String((numbers[numbers.length - 1] || 0) + 10)], texts: [...plan.texts, plan.texts[plan.texts.length - 1] ?? ''] })}>Add another text</button>}
        {seen && <div style={{ borderTop: '1px solid var(--divider)', paddingTop: 12, marginTop: 8 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>What {seen.preview.to} would get{seen.preview.real ? '' : ' (a made-up example: nobody is overdue now)'}</h3>
          {seen.preview.texts.map((t, i) => <p key={i} style={{ background: 'var(--bg-elevated)', borderRadius: 10, padding: 12, margin: '8px 0 0', fontSize: 14, lineHeight: 1.5, overflowWrap: 'anywhere' }}><strong>{seen.days[i]} days late.</strong> {t}</p>)}
          <p style={small}>Customers with a mobile number get a text. The others get an email.</p>
        </div>}
        {error && <p role="alert" style={{ color: '#F87171', fontSize: 14, margin: '10px 0 0' }}>{error}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 20px', alignItems: 'center', marginTop: 12 }}>
          {seen ? <button type="button" style={solid} disabled={busy} onClick={() => void on()}>{busy ? 'Saving…' : d.on ? 'Use these texts' : 'Turn it on'}</button> : (!d.on || edit) && <button type="button" style={solid} disabled={busy} onClick={() => void look()}>{busy ? 'One moment…' : 'See the texts as sent'}</button>}
          {d.on && <button type="button" style={plain} disabled={busy} onClick={() => void act({ action: 'off' })}>Turn it off</button>}
        </div>
        {people.length > 0 && <div style={{ borderTop: '1px solid var(--divider)', marginTop: 16, paddingTop: 12 }}><h3 style={{ margin: 0, fontSize: 14 }}>{d.on ? 'Who is next' : 'Who would be next'}</h3>
          {people.map(n => <div key={n.customer} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0 16px', borderBottom: '1px solid var(--divider)', padding: '6px 0' }}>
            <span style={{ fontSize: 14, minWidth: 0, flex: '1 1 200px' }}>{n.name}<span style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary)' }}>{stopped(n.customer) ? 'Stopped by you' : n.by ? `${n.number}, text ${n.step + 1}, from ${formatAuDate(n.on)}, by ${n.by === 'sms' ? 'text message' : 'email'}` : `${n.number}: no mobile or email on file`}</span></span>
            <button type="button" style={plain} disabled={busy} onClick={() => void act({ action: stopped(n.customer) ? 'resume' : 'stop', customer: n.customer })}>{stopped(n.customer) ? 'Chase again' : 'Stop for this customer'}</button>
          </div>)}
        </div>}
      </div>}
    </section>
  )
}
