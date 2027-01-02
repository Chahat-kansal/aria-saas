'use client'
import { useAir, useFit } from './air'
import { useEffect, useRef, useState } from 'react'
import type { ClosingRecord, ShiftView } from '@/lib/canopy/shift'
import type { Part } from '@/lib/canopy/shift-parts'
import { curve, daySpan, ridge, xOf } from '@/lib/canopy/hills'
import { formatAuTime } from '@/lib/trading-hours'
import { digits, money, type ShiftDesk } from './use-shift'

/** CANOPY-SHIFT-1 — the day in a window: open the business, run it, close it, and read how it went. */
const list = (l: string[]) => l.length < 3 ? l.join(' and ') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]
const clock = (h: number) => formatAuTime(`${String(Math.floor(h % 24)).padStart(2, '0')}:${String(Math.round((h % 1) * 60) % 60).padStart(2, '0')}`)
const longDate = (ymd: string) => new Date(ymd + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })
function Mark({ state }: { state: Part['state'] }) {
  const word = { ok: 'Fine', look: 'Needs a look', todo: 'To do', unknown: 'Not known' }[state]
  return <svg width="20" height="20" viewBox="0 0 20 20" role="img" aria-label={word} fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    {state === 'ok' ? <path d="M4 10.5l4 4 8-9" stroke="var(--c-cool)" /> : state === 'unknown' ? <path d="M5 10h10" stroke="var(--c-soft)" strokeDasharray="1 4" /> : <><circle cx="10" cy="10" r="7.5" stroke="var(--c-hot)" /><path d="M10 6v4.5M10 13.6v.1" stroke="var(--c-hot)" /></>}
  </svg>
}

export function Land({ v }: { v: ShiftView }) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(1000)
  useEffect(() => { const e = box.current; if (!e) return; const o = new ResizeObserver(() => setW(e.clientWidth || 1000)); o.observe(e); return () => o.disconnect() }, [])
  const today = v.sales?.by_hour ?? {}, usual = v.sales?.usual_by_hour ?? {}, s = daySpan(v.hours, today, usual), H = 230, base = 188, high = 104
  const top = Math.max(1, ...Object.values(today), ...Object.values(usual)), now = v.overdue ? s.to : v.now_hour < s.from && v.phase === 'running' && (v.hours?.close ?? 0) > 24 ? v.now_hour + 24 : v.now_hour, nx = xOf(now, s)
  const back = curve(ridge(usual, s, top), w, base, high), front = curve(ridge(today, s, top), w, base, high)
  const sunX = Math.max(40, Math.min(w - 40, nx * w)), sunY = 116 - Math.sin(Math.PI * nx) * 84
  const ticks: number[] = []; for (let h = Math.ceil(s.from); h <= s.to; h += w < 700 ? 3 : 2) if (h > s.from && h < s.to) ticks.push(h)
  const shown = v.phase !== 'before', close = 'Z'
  return <div ref={box} aria-hidden="true">
    {v.phase === 'running' && !!v.sales?.count && <div className="cn-tag" style={{ left: Math.max(76, Math.min(w - 76, sunX)), bottom: H - sunY + 28, transform: 'translateX(-50%)' }}>{money(v.sales.total)}</div>}
    <svg className="cn-land" viewBox={`0 0 ${w} ${H}`} preserveAspectRatio="none">
      <circle className="cn-sun" cx={sunX} cy={sunY} r="21" fill="var(--c-hot)" />
      <path d={`${back} ${close}`} fill="var(--c-cool)" opacity=".22" />
      {shown && <path d={`${front} ${close}`} fill="url(#cn-hill)" />}
      <defs><linearGradient id="cn-hill" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="var(--c-cool)" /><stop offset="1" stopColor="var(--c-orb2)" /></linearGradient></defs>
      <rect x="0" y={base} width={w} height="1" fill="var(--c-edge)" />
      {ticks.map(h => <text key={h} className="cn-hours" x={xOf(h, s) * w} y={base + 22} textAnchor="middle">{clock(h).replace(':00', '')}</text>)}
    </svg>
  </div>
}

function Record({ r, onOpen }: { r: ClosingRecord; onOpen: (route: string, name: string) => void }) {
  const diff = r.sales.usual === null ? '' : Math.abs(r.sales.total - r.sales.usual) < 1 ? ' About the same as usual.' : ` ${money(Math.abs(r.sales.total - r.sales.usual))} ${r.sales.total > r.sales.usual ? 'more' : 'less'} than a usual day like this.`
  const cash = r.tills.map(t => t.difference === null ? 'Counted.' : Math.abs(t.difference) < 0.005 ? `${money(t.counted ?? 0)} counted, exactly right.` : `${money(t.counted ?? 0)} counted, ${money(Math.abs(t.difference))} ${t.difference < 0 ? 'short' : 'over'}.`).join(' ')
  const t = r.tomorrow, rows: Array<[string, string]> = [
    ['Sales', `${money(r.sales.total)} from ${r.sales.count} ${r.sales.count === 1 ? 'sale' : 'sales'}.${diff}`], ['Cash', cash || 'No till was used.'],
    ['Refunds and voids', r.refunds.count || r.voids ? `${r.refunds.count} refunded (${money(r.refunds.total)}), ${r.voids} voided.` : 'None.'],
    ['People', `${r.people.names.length ? `${list(r.people.names)} worked ${r.people.hours} hours.` : 'Nobody clocked in.'}${r.people.still_on.length ? ` ${list(r.people.still_on)} had not clocked out.` : ''}`],
    ...(r.wages ? [['Wages', `${r.wages.cost ? `${money(r.wages.cost)}${r.wages.pct === null ? '' : `, ${r.wages.pct}% of sales`}.` : 'None recorded.'}${r.wages.missing_rates ? ` ${r.wages.missing_rates} ${r.wages.missing_rates === 1 ? 'shift has' : 'shifts have'} no pay rate on file and ${r.wages.missing_rates === 1 ? 'isn’t' : 'aren’t'} counted.` : ''}`] as [string, string]] : []),
    ['Waste', r.waste.count ? `${r.waste.count} logged, ${money(r.waste.cost)} at cost.` : 'None logged.'],
    ['Stock', [r.stock.low.length ? `Running low: ${list(r.stock.low.slice(0, 6))}${r.stock.low.length > 6 ? ` and ${r.stock.low.length - 6} more` : ''}.` : '', r.stock.differences ? `${r.stock.differences} count ${r.stock.differences === 1 ? 'difference waits' : 'differences wait'} for you.` : ''].filter(Boolean).join(' ') || 'Nothing to chase.'],
    ...(r.open_bills ? [['Left unpaid', `${r.open_bills} open ${r.open_bills === 1 ? 'table' : 'tables'}.`] as [string, string]] : []),
    ['Tomorrow', t.closed ? 'Closed, by your opening hours.' : `${t.people.length ? `${list(t.people)} rostered.` : 'Nobody is rostered yet.'} ${t.bookings ? `${t.bookings} ${t.bookings === 1 ? 'booking' : 'bookings'}${t.guests ? ` for ${t.guests}` : ''}.` : 'No bookings yet.'}`],
    ...(r.note ? [['Your note', r.note] as [string, string]] : []),
  ]
  return <section className="cn-record" aria-label="The day’s record"><h2>How the day went</h2>{!!r.unusual?.length && <div className="cn-odd"><Mark state="look" /><div><h3>Out of the ordinary</h3>{r.unusual.map(u => <p key={u}>{u}</p>)}</div></div>}<dl>{rows.map(([k, x]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>{(r.stock.low.length > 0 || (!t.closed && !t.people.length)) && <div className="cn-next"><h3>Get tomorrow ready</h3><div className="cn-row">{r.stock.low.length > 0 && <button className="os-btn" onClick={() => onOpen('/pos/agents/reorder', 'Orders to approve')}>Check what to order</button>}{!t.closed && !t.people.length && <button className="os-btn" onClick={() => onOpen('/dashboard/staff/roster', 'Roster')}>Roster tomorrow</button>}</div></div>}{r.unread.length > 0 && <p className="cn-err">Couldn’t be read when you closed: {list(r.unread)}. Those figures are missing, not zero.</p>}</section>
}


export function Today({ d, onOpen, needs = null, onNeeds }: { d: ShiftDesk; onOpen: (route: string, name: string) => void; /** The one count of what needs the owner, when it is known. */ needs?: number | null; onNeeds?: () => void }) {
  const page = useRef<HTMLDivElement>(null); useFit(page, useAir(), 0.74)
  const { v, err, busy } = d, [closing, setClosing] = useState(false), [float, setFloat] = useState(''), [cash, setCash] = useState(''), [note, setNote] = useState(''), [leave, setLeave] = useState(false), sheet = useRef<HTMLFormElement>(null)
  useEffect(() => { if (closing) sheet.current?.scrollIntoView({ block: 'end' }) }, [closing])
  if (!v) return <div className="cn-pad" role="status">{err || 'Reading the shop…'}</div>
  const looks = v.parts.filter(p => p.state !== 'ok').length, usual = v.sales?.usual_total ?? 0
  const head = v.phase === 'before' ? 'Closed' : v.phase === 'closed' ? 'Closed for the day' : v.overdue ? `${longDate(v.date)} was never closed` : v.sales ? money(v.sales.total) : 'Open'
  const sub = !v.ready ? 'Opening from Canopy isn’t switched on yet. Everything here is live.' : v.phase === 'before' ? (v.hours ? `Doors at ${clock(v.hours.open)}.${usual ? ` A usual day like this brings about ${money(usual)}.` : ''}` : 'Your hours say you’re closed today. You can still open.')
    : v.phase === 'closed' ? `Closed at ${new Date(v.shift!.closed_at!).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}.` : v.overdue ? 'Count the till and close it, then open today.' : `${v.sales ? `${v.sales.count} ${v.sales.count === 1 ? 'sale' : 'sales'} so far.` : 'Sales couldn’t be read just now.'} ${needs !== null ? '' : looks ? `${looks} ${looks === 1 ? 'thing needs' : 'things need'} a look.` : 'Everything is running.'}`
  return <div ref={page} className="cn">
    <header className="cn-head"><div><h1>{head}</h1><p>{sub}{needs !== null && v.phase === 'running' && !v.overdue && (needs ? <button className="cn-go" onClick={onNeeds}>{needs} {needs === 1 ? 'thing needs' : 'things need'} you</button> : 'Nothing needs you right now.')}</p></div>
      {!closing && v.phase === 'running' && <button className="os-btn" onClick={() => { d.setErr(''); setClosing(true) }}>{v.overdue ? 'Close that day' : 'Close for the day'}</button>}
      {v.phase !== 'running' && v.ready && <div className="cn-row">{d.needsFloat && <label>Cash in the drawer<input inputMode="decimal" placeholder={(v.last_float ?? 0).toFixed(2)} value={float} onChange={e => setFloat(digits(e.target.value))} /></label>}<button className="os-btn os-hot" disabled={busy} onClick={() => void d.open(float)}>{busy ? 'Opening…' : v.phase === 'closed' ? 'Open again' : 'Open the shop'}</button></div>}
    </header>
    {err && !closing && <p className="cn-err" role="alert">{err}</p>}
    <Land v={v} />
    {closing && v.closing ? <form className="cn-sheet" ref={sheet} onSubmit={e => { e.preventDefault(); void d.close({ cash, note, leave }).then(ok => { if (ok) { setClosing(false); setCash(''); setNote(''); setLeave(false) } }) }}>
      {v.closing.till ? <label>Cash in the drawer, starting cash included<input inputMode="decimal" autoFocus value={cash} onChange={e => setCash(digits(e.target.value))} /></label> : <p>The till is already counted and closed.</p>}
      {v.closing.still_on.length > 0 && <p>{list(v.closing.still_on)} {v.closing.still_on.length === 1 ? 'hasn’t' : 'haven’t'} clocked out. Closing won’t change their hours.</p>}
      {v.closing.bills > 0 && <label className="cn-check"><input type="checkbox" checked={leave} onChange={e => setLeave(e.target.checked)} />{v.closing.bills === 1 ? 'One table is' : `${v.closing.bills} tables are`} still unpaid. Leave {v.closing.bills === 1 ? 'it' : 'them'} open until tomorrow.</label>}
      <label>Anything for tomorrow? (optional)<textarea rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></label>
      {err && <p className="cn-err" role="alert">{err}</p>}
      <div className="cn-row"><button className="os-btn os-hot" disabled={busy || (v.closing.bills > 0 && !leave)}>{busy ? 'Closing…' : 'Close the shop'}</button><button type="button" className="os-btn" disabled={busy} onClick={() => { setClosing(false); d.setErr('') }}>Keep it open</button></div>
    </form> : v.phase === 'closed' && v.shift?.record ? <Record r={v.shift.record} onOpen={onOpen} /> :
      <ul className="cn-parts">{v.parts.map(p => <li key={p.id}><Mark state={p.state} /><div><h2>{p.title}</h2><p>{p.line}</p>{p.href && <button className="cn-go" onClick={() => onOpen(p.href!, p.title)}>{p.go}</button>}</div></li>)}</ul>}
  </div>
}
