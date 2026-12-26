'use client'
import './canopy.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClosingRecord, ShiftView } from '@/lib/canopy/shift'
import type { Part } from '@/lib/canopy/shift-parts'
import { curve, daySpan, lightOf, ridge, xOf } from '@/lib/canopy/hills'
import { formatAuTime } from '@/lib/trading-hours'
import { useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'

/** CANOPY-SHIFT-1 — Today. Open the business, run it, close it, on one screen. Links open their own window, so the day stays put. */
const money = (n: number) => '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const list = (l: string[]) => l.length < 3 ? l.join(' and ') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]
const clock = (h: number) => formatAuTime(`${String(Math.floor(h % 24)).padStart(2, '0')}:${String(Math.round((h % 1) * 60) % 60).padStart(2, '0')}`)
const longDate = (ymd: string) => new Date(ymd + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })
async function send(method: string, url: string, body: unknown): Promise<{ ok: boolean; d: Record<string, unknown> | null }> {
  const r = await saveFetch(url, { inline: true, method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  return { ok: !!r?.ok, d: r ? await r.json().catch(() => null) : null }
}

function Mark({ state }: { state: Part['state'] }) {
  const word = { ok: 'Fine', look: 'Needs a look', todo: 'To do', unknown: 'Not known' }[state]
  return <svg width="20" height="20" viewBox="0 0 20 20" role="img" aria-label={word} fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    {state === 'ok' ? <path d="M4 10.5l4 4 8-9" stroke="#7fb897" /> : state === 'unknown' ? <path d="M5 10h10" stroke="#cfdbcf" strokeDasharray="1 4" /> : <><circle cx="10" cy="10" r="7.5" stroke="#f0b86a" /><path d="M10 6v4.5M10 13.6v.1" stroke="#f0b86a" /></>}
  </svg>
}

function Land({ v }: { v: ShiftView }) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(1000)
  useEffect(() => { const e = box.current; if (!e) return; const o = new ResizeObserver(() => setW(e.clientWidth || 1000)); o.observe(e); return () => o.disconnect() }, [])
  const today = v.sales?.by_hour ?? {}, usual = v.sales?.usual_by_hour ?? {}, s = daySpan(v.hours, today, usual), H = 230, base = 188, high = 104
  const top = Math.max(1, ...Object.values(today), ...Object.values(usual)), now = v.overdue ? s.to : v.now_hour < s.from && v.phase === 'running' && (v.hours?.close ?? 0) > 24 ? v.now_hour + 24 : v.now_hour, nx = xOf(now, s)
  const back = curve(ridge(usual, s, top), w, base, high), front = curve(ridge(today, s, top), w, base, high)
  const sunX = Math.max(40, Math.min(w - 40, nx * w)), sunY = 116 - Math.sin(Math.PI * nx) * 84
  const ticks: number[] = []; for (let h = Math.ceil(s.from); h <= s.to; h += w < 700 ? 3 : 2) if (h > s.from && h < s.to) ticks.push(h)
  const shown = v.phase !== 'before', close = `L ${w} ${H} L 0 ${H} Z`
  return <div ref={box} aria-hidden="true">
    {v.phase === 'running' && !!v.sales?.count && <div className="cn-tag" style={{ left: Math.max(76, Math.min(w - 76, sunX)), bottom: H - sunY + 28, transform: 'translateX(-50%)' }}>{money(v.sales.total)}</div>}
    <svg className="cn-land" viewBox={`0 0 ${w} ${H}`} preserveAspectRatio="none">
      <circle className="cn-sun" cx={sunX} cy={sunY} r="21" fill="var(--sun)" />
      <path d={`${back} ${close}`} fill="var(--far)" />
      {shown && <path d={`${front} ${close}`} fill="var(--hill)" />}
      <rect x="0" y={base} width={w} height={H - base} fill="var(--ground)" />
      {ticks.map(h => <text key={h} className="cn-hours" x={xOf(h, s) * w} y={base + 22} textAnchor="middle">{clock(h).replace(':00', '')}</text>)}
    </svg>
  </div>
}

function Record({ r }: { r: ClosingRecord }) {
  const diff = r.sales.usual === null ? '' : Math.abs(r.sales.total - r.sales.usual) < 1 ? ' About the same as usual.' : ` ${money(Math.abs(r.sales.total - r.sales.usual))} ${r.sales.total > r.sales.usual ? 'more' : 'less'} than a usual day like this.`
  const cash = r.tills.map(t => t.difference === null ? 'Counted.' : Math.abs(t.difference) < 0.005 ? `${money(t.counted ?? 0)} counted, exactly right.` : `${money(t.counted ?? 0)} counted, ${money(Math.abs(t.difference))} ${t.difference < 0 ? 'short' : 'over'}.`).join(' ')
  const t = r.tomorrow, rows: Array<[string, string]> = [
    ['Sales', `${money(r.sales.total)} from ${r.sales.count} ${r.sales.count === 1 ? 'sale' : 'sales'}.${diff}`], ['Cash', cash || 'No till was used.'],
    ['Refunds and voids', r.refunds.count || r.voids ? `${r.refunds.count} refunded (${money(r.refunds.total)}), ${r.voids} voided.` : 'None.'],
    ['People', `${r.people.names.length ? `${list(r.people.names)} worked ${r.people.hours} hours.` : 'Nobody clocked in.'}${r.people.still_on.length ? ` ${list(r.people.still_on)} had not clocked out.` : ''}`],
    ['Waste', r.waste.count ? `${r.waste.count} logged, ${money(r.waste.cost)} at cost.` : 'None logged.'],
    ['Stock', [r.stock.low.length ? `Running low: ${list(r.stock.low.slice(0, 6))}${r.stock.low.length > 6 ? ` and ${r.stock.low.length - 6} more` : ''}.` : '', r.stock.differences ? `${r.stock.differences} count ${r.stock.differences === 1 ? 'difference waits' : 'differences wait'} for you.` : ''].filter(Boolean).join(' ') || 'Nothing to chase.'],
    ...(r.open_bills ? [['Left unpaid', `${r.open_bills} open ${r.open_bills === 1 ? 'table' : 'tables'}.`] as [string, string]] : []),
    ['Tomorrow', t.closed ? 'Closed, by your opening hours.' : `${t.people.length ? `${list(t.people)} rostered.` : 'Nobody is rostered yet.'} ${t.bookings ? `${t.bookings} ${t.bookings === 1 ? 'booking' : 'bookings'}${t.guests ? ` for ${t.guests}` : ''}.` : 'No bookings yet.'}`],
    ...(r.note ? [['Your note', r.note] as [string, string]] : []),
  ]
  return <section className="cn-record" aria-label="The day’s record"><h2>How the day went</h2><dl>{rows.map(([k, x]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>{r.unread.length > 0 && <p className="cn-err">Couldn’t be read when you closed: {list(r.unread)}. Those figures are missing, not zero.</p>}</section>
}

export default function CanopyToday() {
  const [v, setV] = useState<ShiftView | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [closing, setClosing] = useState(false)
  const [float, setFloat] = useState(''), [cash, setCash] = useState(''), [note, setNote] = useState(''), [leave, setLeave] = useState(false)
  const read = useReader(), quiet = useRef(false), sheet = useRef<HTMLFormElement>(null)
  useEffect(() => { if (closing) sheet.current?.scrollIntoView({ block: 'end' }) }, [closing])
  const load = useCallback(async () => {
    try { const d = await read<ShiftView>('/api/canopy/shift', { fresh: true }); if (!quiet.current) { setV(d); setErr('') } } catch (e) {
      const status = (e as { status?: number }).status
      if (status === 401) { window.location.href = '/login?redirectTo=%2Fcanopy'; return }
      setErr(status && status !== 503 ? 'Today couldn’t be read. It will try again in a moment.' : 'No connection. This is the last I saw.')
    }
  }, [read])
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load() }, 30_000), f = () => void load(); window.addEventListener('focus', f); return () => { clearInterval(t); window.removeEventListener('focus', f) } }, [load])

  async function run(f: () => Promise<string | null>) {
    if (quiet.current) return
    quiet.current = true; setBusy(true); setErr('')
    const e = await f().catch(() => 'That didn’t go through. Try again.')
    quiet.current = false; setBusy(false)
    if (e) { await load(); setErr(e) }
  }
  const done = (d: Record<string, unknown> | null) => { setV(d as unknown as ShiftView); setClosing(false); setCash(''); setNote(''); setLeave(false); window.scrollTo({ top: 0 }); return null }
  const open = () => run(async () => {
    const noTill = !v?.closing?.till && !v?.parts.some(p => p.id === 'till' && p.state === 'look')
    if (noTill) {
      const amount = float === '' ? v?.last_float ?? 0 : Number(float)
      if (!Number.isFinite(amount) || amount < 0) return 'Type the cash in the drawer as a number.'
      const t = await send('POST', '/api/pos/sessions', { opening_float: amount })
      if (!t.ok && !/already open/i.test(String(t.d?.error ?? ''))) return 'The till couldn’t be opened, so the shop is still closed. Try again.'
    }
    const r = await send('POST', '/api/canopy/shift', { op: 'open' })
    return r.ok ? done(r.d) : String(r.d?.error ?? 'No connection, so the shop is still closed.')
  })
  const close = () => run(async () => {
    const till = v?.closing?.till
    if (till) {
      if (cash.trim() === '' || !Number.isFinite(Number(cash)) || Number(cash) < 0) return 'Count the cash in the drawer first.'
      const t = await send('PATCH', `/api/pos/sessions?id=${till.id}`, { actual_cash_cents: Math.round(Number(cash) * 100), count_includes_float: true })
      if (!t.ok) return String(t.d?.error ?? 'No connection, so the till is still open.')
    }
    const r = await send('POST', '/api/canopy/shift', { op: 'close', note, leave_bills: leave })
    return r.ok ? done(r.d) : String(r.d?.error ?? 'No connection. The day is still open.')
  })

  if (!v) return <main className="cn" data-light="dawn"><div className="cn-sky" style={{ flex: 1 }}><div className="cn-say" role="status"><h1>{err ? 'Hold on' : 'Good to see you'}</h1><p className="cn-sub">{err || 'Reading the shop…'}</p></div></div></main>
  const light = lightOf(v.phase, v.now_hour), askFloat = v.phase !== 'running' && !v.parts.some(p => p.id === 'till' && p.state === 'look')
  const looks = v.parts.filter(p => p.state !== 'ok').length, usualTotal = v.sales?.usual_total ?? 0
  const head = v.phase === 'before' ? `${v.business.name} is closed` : v.phase === 'closed' ? `${v.business.name} is closed for the day` : v.overdue ? `${longDate(v.date)} was never closed` : `${v.business.name} is open`
  const sub = !v.ready ? 'Opening from Canopy isn’t switched on yet. Everything below is live.' : v.phase === 'before' ? (v.hours ? `Doors at ${clock(v.hours.open)}.${usualTotal ? ` A usual day like this brings about ${money(usualTotal)}.` : ''}` : 'Your hours say you’re closed today. You can still open.') : v.phase === 'closed' ? `Closed at ${new Date(v.shift!.closed_at!).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}. Nothing more to do.` : v.overdue ? 'Count the till and close it, then open today.' : `${v.sales ? `${v.sales.count} ${v.sales.count === 1 ? 'sale' : 'sales'} so far, ${money(v.sales.total)}.` : 'Sales couldn’t be read just now.'} ${looks ? `${looks} ${looks === 1 ? 'thing needs' : 'things need'} a look.` : 'Everything is running.'}`
  return <main className="cn" data-light={light}>
    <div className="cn-sky">
      <div className="cn-say">
        <p className="cn-when">{v.overdue ? 'An earlier day is still open' : longDate(v.date)}</p>
        <h1>{head}</h1><p className="cn-sub">{sub}</p>
        {err && !closing && <p className="cn-err" role="alert">{err}</p>}
        {!closing && <div className="cn-do">
          {v.phase !== 'running' && v.ready && askFloat && <label>Cash in the drawer to start<input className="cn-cash" inputMode="decimal" placeholder={(v.last_float ?? 0).toFixed(2)} value={float} onChange={e => setFloat(e.target.value.replace(/[^\d.]/g, ''))} /></label>}
          {v.phase === 'before' && <button className="cn-main" disabled={busy || !v.ready} onClick={open}>{busy ? 'Opening…' : `Open ${v.business.name}`}</button>}
          {v.phase === 'running' && <button className={v.overdue ? 'cn-main' : 'cn-quiet'} onClick={() => { setErr(''); setClosing(true) }}>{v.overdue ? 'Close that day' : 'Close for the day'}</button>}
          {v.phase === 'closed' && <button className="cn-quiet" disabled={busy} onClick={open}>{busy ? 'Opening…' : 'Open again'}</button>}
        </div>}
      </div>
      <Land v={v} />
    </div>
    <div className="cn-ground">
      {closing && v.closing ? <form className="cn-sheet" ref={sheet} onSubmit={e => { e.preventDefault(); void close() }}>
        <h2>Close {v.business.name}</h2>
        {v.closing.till ? <label>Cash in the drawer, starting cash included<input className="cn-cash" inputMode="decimal" autoFocus value={cash} onChange={e => setCash(e.target.value.replace(/[^\d.]/g, ''))} /></label> : <p>The till is already counted and closed.</p>}
        {v.closing.still_on.length > 0 && <p>{list(v.closing.still_on)} {v.closing.still_on.length === 1 ? 'hasn’t' : 'haven’t'} clocked out. Closing won’t change their hours.</p>}
        {v.closing.bills > 0 && <label className="cn-check"><input type="checkbox" checked={leave} onChange={e => setLeave(e.target.checked)} />{v.closing.bills === 1 ? 'One table is' : `${v.closing.bills} tables are`} still unpaid. Leave {v.closing.bills === 1 ? 'it' : 'them'} open until tomorrow.</label>}
        <label>Anything for tomorrow? (optional)<textarea rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></label>
        {err && <p className="cn-err" role="alert">{err}</p>}
        <div className="cn-row"><button className="cn-main" disabled={busy || (v.closing.bills > 0 && !leave)}>{busy ? 'Closing…' : `Close ${v.business.name}`}</button><button type="button" className="cn-quiet" disabled={busy} onClick={() => { setClosing(false); setErr('') }}>Keep it open</button></div>
      </form> : v.phase === 'closed' && v.shift?.record ? <Record r={v.shift.record} /> :
        <ul className="cn-parts">{v.parts.map((p, i) => <li className="cn-part" key={`${v.phase}-${p.id}`} style={{ animationDelay: `${i * 90}ms` }}><Mark state={p.state} /><div><h2>{p.title}</h2><p>{p.line}</p>{p.href && <a className="cn-go" href={p.href} target="_blank" rel="noopener">{p.go}</a>}</div></li>)}</ul>}
    </div>
  </main>
}
