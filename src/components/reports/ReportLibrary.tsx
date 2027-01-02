'use client'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { useBusiness } from '@/components/providers/BusinessProvider'
import DateRangePicker, { presetRange, rangeYmd, type DateRange } from './DateRangePicker'
import { AREAS, findReports, notFollowed, openAt, type Area, type LibraryEntry } from '@/lib/reports/library'
import type { Library } from '@/lib/reports/library-store'

/** M265 — every report in one list, with the dates, shop and kind of product picked once. Used by /pos/reports and /dashboard/reports. */
interface Section { title: string; columns: string[]; rows: Array<Array<string | number>>; empty?: string; total_row?: Array<string | number> }
interface Report { title: string; period_label: string; sections: Section[]; note: string | null }
const line = '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)'
const field: React.CSSProperties = { minHeight: 44, padding: '8px 12px', borderRadius: 10, border: line, background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 16, fontFamily: 'inherit', maxWidth: '100%', boxSizing: 'border-box' }
const btn: React.CSSProperties = { ...field, fontSize: 14, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }
const quiet: React.CSSProperties = { fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export default function ReportLibrary() {
  const tz = (useBusiness() as { timezone?: string | null } | null)?.timezone
  const lib = useRead<Library>('/api/reports/library', { what: 'your reports', quiet: true })
  const [range, setRange] = useState<DateRange>(() => ({ ...presetRange('This Month', tz), preset: 'This Month' })), [shop, setShop] = useState(''), [kind, setKind] = useState('')
  const [q, setQ] = useState(''), [area, setArea] = useState<Area | null>(null), [open, setOpen] = useState<LibraryEntry | null>(null)
  const f = { from: rangeYmd(range.from), to: rangeYmd(range.to) }, d = lib.data
  const found = useMemo(() => findReports(d?.entries ?? [], q, area), [d, q, area])
  const areas = AREAS.filter(a => d?.entries.some(e => e.area === a))

  // /dashboard/reports?open=sales_per_hour opens one straight away.
  useEffect(() => { const id = new URLSearchParams(window.location.search).get('open'); const e = id ? d?.entries.find(x => x.id === id && x.run) : null; if (e) setOpen(o => o ?? e) }, [d])

  if (lib.error && !d) return <div role="alert" style={{ padding: 16, border: line, borderRadius: 12 }}><p style={{ ...quiet, color: 'var(--text-primary)' }}>{lib.error}</p><button style={{ ...btn, marginTop: 10 }} onClick={() => void lib.reload()}>Try again</button></div>
  if (!d) return <div aria-busy="true" aria-label="Loading your reports" style={{ height: 220, borderRadius: 12, background: 'var(--bg-surface)' }} />
  return (
    <section aria-label="All reports" data-testid="report-library">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
        {d.shops.length > 1 && <select aria-label="Shop" value={shop} onChange={e => setShop(e.target.value)} style={field}><option value="">All shops</option>{d.shops.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        {open?.category && d.categories.length > 0 && <select aria-label="Kind of product" value={kind} onChange={e => setKind(e.target.value)} style={field}><option value="">All products</option>{d.categories.map(c => <option key={c}>{c}</option>)}</select>}
      </div>
      {open ? <Shown key={open.id} e={open} f={f} shop={shop} kind={kind} lib={d} reload={lib.reload} back={() => setOpen(null)} /> : <>
        <input type="search" aria-label="Find a report" placeholder="Find a report" value={q} onChange={e => setQ(e.target.value)} style={{ ...field, width: '100%', marginBottom: 10 }} />
        <div role="group" aria-label="Kind of report" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
          {[null, ...areas].map(a => <button key={a ?? 'all'} aria-pressed={area === a} onClick={() => setArea(a)} style={{ ...btn, padding: '6px 14px', fontWeight: area === a ? 700 : 500, borderColor: area === a ? 'var(--text-primary)' : undefined }}>{a ?? 'All'}</button>)}
        </div>
        {d.missing.length > 0 && <p role="status" style={{ ...quiet, marginBottom: 12 }}>Could not be read just now: {d.missing.join(', ')}. The rest is here.</p>}
        {found.length === 0 && <p style={quiet}>{q ? `No report matches “${q}”.` : 'Nothing here yet.'} {(q || area) && <button style={{ ...btn, marginLeft: 8 }} onClick={() => { setQ(''); setArea(null) }}>Show all</button>}</p>}
        {areas.filter(a => found.some(e => e.area === a)).map(a => (
          <div key={a} style={{ marginBottom: 20 }}>
            <h3 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 4px', color: 'var(--text-primary)' }}>{a}</h3>
            {found.filter(e => e.area === a).slice(0, q || area ? 200 : 20).map(e => <Row key={e.id} e={e} f={f} shop={!!shop} sent={d.schedules.filter(s => e.run && s.type === e.run && s.active).length} open={() => { setOpen(e); window.scrollTo({ top: 0 }) }} />)}
            {!q && !area && found.filter(e => e.area === a).length > 20 && <button style={{ ...btn, marginTop: 8 }} onClick={() => setArea(a)}>Show all {found.filter(e => e.area === a).length}</button>}
          </div>))}
      </>}
    </section>
  )
}

function Row({ e, f, shop, sent, open }: { e: LibraryEntry; f: { from: string; to: string }; shop: boolean; sent: number; open: () => void }) {
  const all = notFollowed(e, { shop }), away = /^https?:/.test(e.href ?? '')
  const inside = <>
    <span style={{ flex: '1 1 200px', minWidth: 0 }}><span style={{ display: 'block', fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{e.title}</span><span style={{ ...quiet, display: 'block' }}>{e.what}</span></span>
    <span style={{ ...quiet, textAlign: 'right' }}>{[e.made_at ? new Date(e.made_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : null, sent ? 'Sent by email' : null, all].filter(Boolean).join(' · ')}</span>
  </>
  const style: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: '2px 16px', alignItems: 'center', width: '100%', textAlign: 'left', padding: '12px 2px', minHeight: 52, background: 'none', border: 'none', borderBottom: line, color: 'inherit', textDecoration: 'none', cursor: 'pointer', fontFamily: 'inherit', boxSizing: 'border-box' }
  return e.run ? <button data-report={e.id} style={style} onClick={open}>{inside}</button>
    : away ? <a data-report={e.id} style={style} href={e.href} target="_blank" rel="noopener noreferrer">{inside}</a>
    : <Link data-report={e.id} style={style} href={openAt(e, f)}>{inside}</Link>
}

function Shown({ e, f, shop, kind, lib, reload, back }: { e: LibraryEntry; f: { from: string; to: string }; shop: string; kind: string; lib: Library; reload: () => Promise<void>; back: () => void }) {
  const url = `/api/reports/library/run?${new URLSearchParams({ type: e.run!, from: f.from, to: f.to, ...(shop ? { outlet_id: shop } : {}), ...(e.category && kind ? { category: kind } : {}) })}`
  const r = useRead<{ report: Report }>(url, { what: e.title, quiet: true }), rep = r.data?.report
  return (
    <div data-testid="report-open">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 }}>
        <button style={btn} onClick={back}>All reports</button>
        <a style={btn} href={url + '&format=csv'} download>Spreadsheet</a><a style={btn} href={url + '&format=pdf'} download>PDF</a>
      </div>
      <h3 style={{ fontSize: 20, fontWeight: 700, margin: '6px 0 2px', color: 'var(--text-primary)' }}>{e.title}</h3>
      <p style={quiet}>{e.what}. {!e.dates && 'This one shows how things stand now, whatever dates are picked. '}{notFollowed(e, { shop: !!shop }) && `${notFollowed(e, { shop: !!shop })}. `}</p>
      {r.error && !rep && <div role="alert" style={{ margin: '14px 0' }}><p style={{ ...quiet, color: 'var(--text-primary)' }}>{r.error}</p><button style={{ ...btn, marginTop: 8 }} onClick={() => void r.reload()}>Try again</button></div>}
      {!rep && !r.error && <div aria-busy="true" aria-label="Working it out" style={{ height: 180, borderRadius: 12, background: 'var(--bg-surface)', marginTop: 14 }} />}
      {rep?.sections.map(s => (
        <div key={s.title} style={{ marginTop: 18 }}>
          <h4 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 6px', color: 'var(--text-primary)' }}>{s.title}</h4>
          {s.rows.length === 0 ? <p style={quiet}>{s.empty ?? 'Nothing in these dates.'}</p> : (
            <div style={{ overflowX: 'auto', border: line, borderRadius: 12 }} tabIndex={0} role="region" aria-label={s.title}><table data-keep-table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
              <thead><tr>{s.columns.map((c, i) => <th key={c} scope="col" style={{ textAlign: i ? 'right' : 'left', padding: '10px 12px', fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)', borderBottom: line, whiteSpace: 'nowrap' }}>{c}</th>)}</tr></thead>
              <tbody>{s.rows.map((row, n) => <tr key={n}>{row.map((v, i) => <td key={i} style={{ textAlign: i ? 'right' : 'left', padding: '9px 12px', borderBottom: line, whiteSpace: i ? 'nowrap' : 'normal', minWidth: i ? undefined : 110 }}>{v}</td>)}</tr>)}</tbody>
              {s.total_row && <tfoot><tr>{s.total_row.map((v, i) => <td key={i} style={{ textAlign: i ? 'right' : 'left', padding: '10px 12px', fontWeight: 700, whiteSpace: 'nowrap' }}>{v}</td>)}</tr></tfoot>}
            </table></div>)}
        </div>))}
      {rep?.note && <p style={{ ...quiet, marginTop: 12 }}>{rep.note}</p>}
      {lib.owner && <Email e={e} lib={lib} reload={reload} />}
    </div>
  )
}

/** Goes on the schedule the other reports already use (scheduled_pdf_reports). It is made fresh each time: yesterday's day, or the last 7 days. */
function Email({ e, lib, reload }: { e: LibraryEntry; lib: Library; reload: () => Promise<void> }) {
  const now = lib.schedules.filter(s => s.type === e.run), [form, setForm] = useState(false), [to, setTo] = useState(''), [period, setPeriod] = useState<'weekly' | 'daily'>('weekly'), [day, setDay] = useState(1), [busy, setBusy] = useState(false), [said, setSaid] = useState('')
  const hour = (h: number | null) => (h == null ? '' : ` at ${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`)
  async function save() {
    const email = to.trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setSaid('Type the email address it should go to.'); return }
    setBusy(true); setSaid('')
    const r = await saveFetch('/api/inventory/reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: e.run, period, day_of_week: day, recipients: [email] }) })
    setBusy(false); if (!r.ok) return
    setForm(false); setTo(''); setSaid('It is on the schedule.'); await reload()
  }
  async function stop(id: string) { setBusy(true); const r = await saveFetch('/api/inventory/reports?id=' + id, { method: 'DELETE' }); setBusy(false); if (r.ok) { setSaid('It will not be sent any more.'); await reload() } }
  return (
    <div style={{ marginTop: 20, paddingTop: 14, borderTop: line }}>
      {now.map(s => <div key={s.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 8 }}><p style={{ ...quiet, flex: '1 1 200px', color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>Emailed to {s.to.join(', ')} every {s.frequency === 'weekly' ? DAYS[s.day_of_week ?? 1] : 'day'}{hour(s.hour)}</p><button style={btn} disabled={busy} onClick={() => void stop(s.id)}>Stop sending</button></div>)}
      {!form ? <button style={btn} onClick={() => { setForm(true); setSaid('') }}>Send this by email</button> : (
        <form onSubmit={x => { x.preventDefault(); void save() }} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <label style={{ ...quiet, flex: '1 1 220px' }}>Email address<input type="email" value={to} onChange={x => setTo(x.target.value)} style={{ ...field, width: '100%', display: 'block', marginTop: 4 }} /></label>
          <label style={quiet}>How often<select value={period} onChange={x => setPeriod(x.target.value as 'weekly' | 'daily')} style={{ ...field, display: 'block', marginTop: 4 }}><option value="weekly">Every week</option><option value="daily">Every day</option></select></label>
          {period === 'weekly' && <label style={quiet}>On<select value={day} onChange={x => setDay(Number(x.target.value))} style={{ ...field, display: 'block', marginTop: 4 }}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>}
          <button type="submit" disabled={busy} style={btn}>{busy ? 'Saving…' : 'Put it on the schedule'}</button><button type="button" style={btn} onClick={() => setForm(false)}>Cancel</button>
        </form>)}
      {said && <p role="status" style={{ ...quiet, marginTop: 8 }}>{said}</p>}
    </div>
  )
}
