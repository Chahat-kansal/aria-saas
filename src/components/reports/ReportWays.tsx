'use client'
/** M267 — how else a report goes, and what happened to each one. Both read one address, so one request serves the page. */
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { MOST_TEXTS, NO_EXTRA, stateWords, WAY_WORDS, type Delivery, type Extra } from '@/lib/reports/deliveries'

interface Sent { items: Delivery[]; extras: Record<string, Extra>; phones: number | null; daily: Array<{ id: string; label: string }> }
const URL = '/api/scheduled-reports/sent', DIM = 'rgba(255,255,255,0.6)', json = { 'Content-Type': 'application/json' }
const useSent = () => useRead<Sent>(URL, { what: 'what was sent', quiet: true })
const btn: React.CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 9, border: '1px solid rgba(255,255,255,0.15)', background: 'transparent', color: 'var(--text-primary,#E8EDE7)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }
const box: React.CSSProperties = { minHeight: 44, width: '100%', boxSizing: 'border-box', padding: '0 12px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.05)', color: 'var(--text-primary,#E8EDE7)', fontSize: 16, fontFamily: 'inherit' }

/** Under one report: a phone alert and texts, both off until picked. */
export function ReportWays({ id }: { id: string }) {
  const read = useSent(), now = read.data?.extras[id] ?? NO_EXTRA, [adding, setAdding] = useState(false), [f, setF] = useState({ name: '', phone: '' }), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const save = async (e: Extra) => {
    setBusy(true); setErr('')
    const r = await saveFetch(URL, { inline: true, method: 'PUT', headers: json, body: JSON.stringify({ report_id: id, ...e }) })
    if (!r.ok) setErr((await r.json().catch(() => null) as { error?: string } | null)?.error ?? 'That was not saved.'); else { await read.reload(); setAdding(false); setF({ name: '', phone: '' }) }
    setBusy(false)
  }
  if (!read.data) return read.error ? <p style={{ fontSize: 13, color: DIM, margin: '8px 0 0' }}>Other ways to send it could not be read.</p> : null
  return (
    <div data-testid="report-ways" style={{ marginTop: 10, paddingTop: 6, borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: 14 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, cursor: 'pointer' }}><input type="checkbox" checked={now.push} disabled={busy} onChange={e => void save({ ...now, push: e.target.checked })} style={{ width: 20, height: 20, accentColor: '#7FB897' }} />Also alert my phone</label>
      {now.push && read.data.phones === 0 && <p style={{ fontSize: 13, color: '#F0B860', margin: '0 0 8px' }}>No phone has alerts turned on yet, so nothing will arrive. Turn them on in the owner app on your phone.</p>}
      {now.sms.map(s => <div key={s.phone} style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>Text to {s.name ? `${s.name}, ` : ''}{s.phone}</span><button type="button" disabled={busy} onClick={() => void save({ ...now, sms: now.sms.filter(x => x.phone !== s.phone) })} style={{ ...btn, border: 'none' }}>Remove</button></div>)}
      {adding ? <div style={{ display: 'grid', gap: 8, margin: '4px 0' }}>
        <input aria-label="Who the text is for" placeholder="Name" value={f.name} maxLength={60} onChange={e => setF({ ...f, name: e.target.value })} style={box} />
        <input aria-label="Mobile number" placeholder="Mobile, like 0412 345 678" inputMode="tel" value={f.phone} maxLength={20} onChange={e => setF({ ...f, phone: e.target.value })} style={box} />
        <p style={{ fontSize: 13, color: DIM, margin: 0 }}>A short text with a link to the report. The link shows takings to anyone who has it, and closes after two weeks.</p>
        <div style={{ display: 'flex', gap: 8 }}><button type="button" disabled={busy || f.phone.trim().length < 8} onClick={() => void save({ ...now, sms: [...now.sms, { name: f.name, phone: f.phone }] })} style={{ ...btn, background: '#2D5240', opacity: busy || f.phone.trim().length < 8 ? 0.55 : 1 }}>{busy ? 'Saving…' : 'Add this mobile'}</button><button type="button" onClick={() => { setAdding(false); setErr('') }} style={{ ...btn, border: 'none' }}>Cancel</button></div>
      </div> : now.sms.length < MOST_TEXTS && <button type="button" onClick={() => setAdding(true)} style={{ ...btn, border: 'none', padding: 0, color: '#9AD0B2' }}>Also send a text</button>}
      {err && <p role="alert" style={{ fontSize: 13.5, color: '#FCA5A5', margin: '4px 0 0' }}>{err}</p>}
    </div>
  )
}

const when = (iso: string, tz?: string | null) => new Date(iso).toLocaleString('en-AU', { timeZone: tz ?? 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
/** What was sent, where, when, and whether it arrived. Asking the senders is a button: nothing is asked by looking. */
export function SentReports({ timezone }: { timezone?: string | null }) {
  const read = useSent(), [busy, setBusy] = useState(''), [said, setSaid] = useState(''), [all, setAll] = useState(false)
  const post = async (b: Record<string, unknown>, k: string, done: string) => { setBusy(k); setSaid(''); const r = await saveFetch(URL, { inline: true, method: 'POST', headers: json, body: JSON.stringify(b) }); const d = await r.json().catch(() => null) as { error?: string } | null; await read.reload(); setSaid(r.ok ? done : d?.error ?? 'That did not go through.'); setBusy('') }
  const again = (d: Delivery) => { if ((d.state === 'sent' || d.state === 'arrived') && !window.confirm(`${d.to} has had this one. Send it again?`)) return; void post({ action: 'again', id: d.id }, d.id, 'Sent again. It is the top line.') }
  const items = read.data?.items ?? [], now = Date.now(), newest = (d: Delivery) => !items.some(x => x.report_id === d.report_id && x.day === d.day && x.way === d.way && x.to === d.to && x.go > d.go)
  return (
    <section aria-label="What was sent" style={{ marginTop: 32 }}>
      {(read.data?.daily ?? []).map(r => <div key={r.id} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, padding: '14px 18px', marginBottom: 10 }}><b style={{ fontSize: 14 }}>{r.label}</b><p style={{ fontSize: 13, color: DIM, margin: '2px 0 0' }}>Set up in Ask Aria. It goes by email.</p><ReportWays id={r.id} /></div>)}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 20 }}><h2 style={{ fontSize: 17, fontWeight: 700, margin: 0, flex: 1 }}>What was sent</h2>{items.some(d => d.state === 'sent' && d.ref) && <button type="button" disabled={!!busy} onClick={() => void post({ action: 'check' }, 'check', 'Asked. Anything the senders know is below.')} style={btn}>{busy === 'check' ? 'Asking…' : 'Check what arrived'}</button>}</div>
      <p aria-live="polite" style={{ fontSize: 14, color: DIM, margin: '6px 0 0' }}>{said}</p>
      {read.error && !read.data && <p role="alert" style={{ fontSize: 14, color: '#FCA5A5' }}>The list could not be read. <button type="button" onClick={() => void read.reload()} style={btn}>Try again</button></p>}
      {read.data && !items.length && <p style={{ fontSize: 14, color: DIM }}>Nothing has been sent since this list began. Each report will show here when it goes.</p>}
      {(all ? items : items.slice(0, 20)).map(d => { const s = stateWords(d, now); return (
        <div key={d.id} data-testid="sent-line" style={{ borderTop: '1px solid rgba(255,255,255,0.08)', padding: '12px 0', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 1.45, overflowWrap: 'anywhere' }}><b>{d.label}</b>{d.go > 1 ? ', sent again' : ''}<div style={{ color: DIM }}>{WAY_WORDS[d.way]} to {d.to.split(', ').join(', ')}</div><div style={{ color: DIM }}>{when(d.at, timezone)}</div><div style={{ color: s.tone === 'good' ? '#9AD0B2' : s.tone === 'bad' ? '#FCA5A5' : 'inherit', fontWeight: 600 }}>{s.words}</div></div>
          {!d.elsewhere && newest(d) && s.words !== 'Sending' && <button type="button" disabled={!!busy} onClick={() => again(d)} style={{ ...btn, flexShrink: 0 }}>{busy === d.id ? 'Sending…' : 'Send again'}</button>}
        </div>) })}
      {items.length > 20 && !all && <button type="button" onClick={() => setAll(true)} style={btn}>Show all {items.length}</button>}
    </section>
  )
}
