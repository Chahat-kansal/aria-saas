'use client'
/**
 * ARIA-PHONE-7 — the Time machine: any day of the shop played back in about a minute, in the owner's own room, and the next one as far as it can be known. One figure is one sale.
 * What was not written down is said and never filled in: where somebody sat, when a clock nobody stopped ended. The same day can be read as a list.
 */
import './space.css'
import './replay.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Box, ChevronLeft, ChevronRight, List, Pause, Play, RotateCcw } from 'lucide-react'
import { useReader } from '@/lib/query/use-read'
import { canUseWebGL } from '@/lib/webgl/webgl-support'
import { buzz, reduced } from '@/lib/owner-phone/motion'
import { dateName, dayName, type ShopRow } from '@/lib/owner-phone/space'
import { clockOf, dayLine, hills, hourlyBy, hoursOf, justSold, moments, paceOf, raceLine, speedAt, takenBy, type Film } from '@/lib/owner-phone/replay'
import { Tabs } from './Tabs'
import { useLook } from './SpaceView'
import type { turnable as Turnable } from './turn'
import type { openReplay as OpenReplay } from './replay-scene'

interface Days { today: string; next: string | null; days: { date: string; revenue: number; sales: number }[] }
const $ = (n: number) => '$' + n.toLocaleString('en-AU', Number.isInteger(n) ? undefined : { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** A shop that has not drawn its floor still has a door and a counter. */
const PLAIN = [['counter', 430, 120, 60, 220], ['entrance', 40, 260, 64, 64]].map(([k, x, y, w, h], i) => ({ id: 'plain-' + i, name: '', element_type: k, pos_x: x, pos_y: y, width: w, height: h })) as unknown as ShopRow[]

export default function ReplayView({ business, day }: { business: { id: string; slug: string; name: string }; day: string | null }) {
  const router = useRouter(), read = useReader(), look = useLook(business.id), base = '/owner/' + business.slug, url = '/api/owner/space?business_id=' + encodeURIComponent(business.id) + '&see='
  const [days, setDays] = useState<Days | null>(null), [rows, setRows] = useState<ShopRow[] | null>(null), [date, setDate] = useState<string | null>(day), [film, setFilm] = useState<Film | null>(null), [failed, setFailed] = useState<'' | 'no' | 'owner'>(''), [playing, setPlaying] = useState(false), [asList, setAsList] = useState(false), [flat, setFlat] = useState(false), [ready, setReady] = useState(false), [rival, setRival] = useState<'usual' | 'best'>('usual')
  const box = useRef<HTMLDivElement>(null), turn = useRef<ReturnType<typeof Turnable> | null>(null), scene = useRef<ReturnType<typeof OpenReplay> | null>(null), at = useRef(0), filmNow = useRef<Film | null>(null), other = useRef<'usual' | 'best'>('usual')
  const clockEl = useRef<HTMLElement>(null), sumEl = useRef<HTMLSpanElement>(null), raceEl = useRef<HTMLButtonElement>(null), head = useRef<HTMLElement>(null), past = useRef<SVGRectElement>(null), bar = useRef<HTMLInputElement>(null), soldEl = useRef<HTMLDivElement>(null), crewEl = useRef<HTMLElement>(null)
  const framed = typeof window !== 'undefined' && window.self !== window.top
  const oops = (e: unknown) => setFailed(/403|owner/i.test(String((e as Error)?.message)) ? 'owner' : 'no')

  const loadDays = useCallback(async () => {
    setFailed('')
    try {
      const [d, s] = await Promise.all([read<Days>(url + 'days', { what: 'your days', quiet: true }), read<{ rows: ShopRow[] }>(url + 'shop', { what: 'your floor', quiet: true })])
      setDays(d); setRows(s.rows.length ? s.rows : PLAIN); setDate(v => v ?? d.days[d.days.length - 1]?.date ?? d.today)
    } catch (e) { oops(e) }
  }, [read, url])
  useEffect(() => { void loadDays(); if (!canUseWebGL()) setFlat(true) }, [loadDays])
  const loadFilm = useCallback(async (d: string) => { setFailed(''); try { const f = await read<Film>(url + 'day&date=' + d, { what: 'that day', fresh: true, quiet: true }); return f } catch (e) { oops(e); return null } }, [read, url])
  useEffect(() => { if (!date) return; let live = true; setPlaying(false); setFilm(null); void loadFilm(date).then(f => { if (live && f) { at.current = reduced() ? f.now ?? f.to : f.from; setFilm(f); setPlaying(!reduced() && f.sales.length + f.shifts.length > 0) } }); return () => { live = false } }, [date, loadFilm])

  const list = asList || flat, end = film ? Math.min(film.to, film.now ?? film.to) : 0
  /** Everything that changes with the minute is written here, straight to the page: React has nothing to do while the film runs. */
  const paint = useCallback(() => {
    const f = filmNow.current; if (!f) return
    const m = at.current, t = takenBy(f, m), k = (m - f.from) / (f.to - f.from), set = (e: HTMLElement | null, s: string) => { if (e && e.textContent !== s) e.textContent = s }
    set(clockEl.current, clockOf(m)); set(sumEl.current, f.kind === 'next' && !t.n ? 'Nobody expected yet' : (f.kind === 'next' ? 'About ' : '') + $(Math.round(t.sum)) + ', ' + t.n + (t.n === 1 ? ' sale' : ' sales'))
    if (head.current) head.current.style.transform = 'translate3d(' + (k * (head.current.parentElement?.clientWidth ?? 0)).toFixed(1) + 'px,0,0)'
    past.current?.setAttribute('width', String(Math.max(0, k) * 100))
    if (bar.current) { bar.current.value = String(m); bar.current.setAttribute('aria-valuetext', clockOf(m) + ', ' + $(Math.round(t.sum))) }
    const o = f[other.current] ?? f.usual ?? f.best, r = raceLine(f, o, m); if (raceEl.current) { set(raceEl.current, r?.text ?? ''); raceEl.current.dataset.up = r && r.ahead >= 1 ? '1' : r && r.ahead <= -1 ? '0' : '' }
    const on = f.shifts.filter(x => m >= x.in && m < (x.out ?? Infinity)).map(x => x.name); set(crewEl.current, on.length ? (on.length < 3 ? on.join(' and ') : on.slice(0, 2).join(', ') + ' and ' + (on.length === 3 ? on[2] : on.length - 2 + ' more')) + (f.kind === 'next' ? ' rostered' : ' working') : '')
    const s = scene.current; if (!s) return
    s.play(f, m); turn.current?.wake()
  }, [])
  const pins = useCallback(() => {
    const f = filmNow.current, s = scene.current; if (!f || !s) return
    const sold = f.kind === 'next' ? null : justSold(f, at.current), e = soldEl.current
    if (e) { const p = s.where(s.places.counter.x, 1.95, s.places.counter.z), w = e.parentElement!.clientWidth; e.dataset.on = sold ? '1' : ''; if (sold) { const a = $(sold.total), b = sold.what; if (e.firstChild!.textContent !== a) e.firstChild!.textContent = a; if (e.lastChild!.textContent !== b) e.lastChild!.textContent = b } const half = e.offsetWidth / 2 + 8; e.style.transform = 'translate3d(' + Math.max(half, Math.min(w - half, p.x)).toFixed(1) + 'px,' + Math.max(118, p.y).toFixed(1) + 'px,0) translate(-50%,-100%)' }
  }, [])

  /* the room */
  useEffect(() => {
    if (!rows || list || !box.current) return
    const el = box.current; let off = false, w = 0, tall = 0, closeAll = () => {}
    const go = async () => {
      closeAll(); setReady(false); const r = el.getBoundingClientRect(), canvas = document.createElement('canvas'); w = r.width; tall = r.height; if (!r.width || !r.height) return
      el.prepend(canvas); let gone = false; const kept = turn.current ? { ...turn.current.view } : { turn: 0.5, lift: 0.7, zoom: r.width < r.height * 1.05 ? 1.16 : 1, x: 0, z: 0 }
      closeAll = () => { gone = true; turn.current?.close(); turn.current = null; scene.current?.close(); scene.current = null; canvas.remove() }
      try {
        const [{ turnable }, { openReplay }] = await Promise.all([import('./turn'), import('./replay-scene')]); if (gone || off) return
        const s = scene.current = openReplay(canvas, r.width, r.height, look, rows)
        turn.current = turnable(el, kept, { turn: [0.1, 1.46], lift: [0.25, 1.5], zoom: [1, 4], slide: [5, 5] }, { still: reduced(), draw: v => { s.look(v); pins() }, tap: () => { buzz(4); setPlaying(p => !p) } })
        canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!gone) setFlat(true) }); setReady(true); paint()
      } catch { closeAll(); setFlat(true) }
    }
    void go(); const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (w && (Math.abs(r.width - w) > 2 || Math.abs(r.height - tall) > 2)) void go() }); ro.observe(el)
    return () => { off = true; ro.disconnect(); closeAll() }
  }, [rows, list, look, paint, pins])

  useEffect(() => { filmNow.current = film; paint() }, [film, paint, list])
  useEffect(() => { other.current = rival; paint() }, [rival, paint])
  /* the film */
  useEffect(() => {
    if (!playing || !film || (!ready && !list)) return
    if (at.current >= end - 0.5) at.current = film.from
    let raf = 0, last = performance.now(), seen = '', speed = 1; const pace = paceOf(film) / 1000
    const step = (t: number) => {
      const dt = Math.min(60, t - last); last = t
      const want = speedAt(film, at.current); speed += (want - speed) * Math.min(1, dt / 220)
      at.current = Math.min(end, at.current + dt * pace * speed); paint()
      const s = justSold(film, at.current); if (s && s.id !== seen && film.kind !== 'next') { seen = s.id; buzz(3) }
      if (at.current >= end) { setPlaying(false); return }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf)
  }, [playing, film, end, paint, ready, list])
  useEffect(() => { const f = () => { if (document.hidden) setPlaying(false) }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f) }, [])
  const jump = (m: number) => { buzz(6); if (film) { at.current = Math.max(film.from, Math.min(end, m - paceOf(film) * 1.2)); paint(); setPlaying(!reduced()) } }

  const all = useMemo(() => (days ? [...new Set([...days.days.map(d => d.date), days.today, ...(days.next ? [days.next] : [])])].sort() : []), [days]), i = date ? all.indexOf(date) : -1
  const stops = useMemo(() => (film ? moments(film) : []), [film]), bars = useMemo(() => (film ? hills(film) : []), [film]), top = days?.days.length ? days.days.reduce((a, b) => (b.revenue > a.revenue ? b : a)) : null
  const o = film ? film[rival] ?? film.usual ?? film.best : null, high = film ? Math.max(film.total, o?.total ?? 0, 0.01) : 1
  const line = (by: (m: number) => number) => (film ? Array.from({ length: 41 }, (_, n) => { const m = film.from + ((film.to - film.from) * n) / 40; return (n * 2.5).toFixed(1) + ',' + (38 - (by(m) / high) * 34).toFixed(1) }) : [])
  const mine = film ? line(m => takenBy(film, m).sum).filter((_, n) => film.now === null || film.from + ((film.to - film.from) * n) / 40 <= film.now + 10).join(' ') : '', theirs = film && o ? line(m => hourlyBy(o.by_hour, m)).join(' ') : ''
  const label = date && days ? (date === days.today ? 'Today' : date === days.next ? dayName(date) + ', not yet' : dayName(date) + ', ' + dateName(date)) : ' '
  const note = !film ? '' : film.kind === 'next' ? [film.booked?.count ? film.booked.count + (film.booked.count === 1 ? ' booking' : ' bookings') + (film.booked.guests ? ' for ' + film.booked.guests : '') + ' so far' : '', film.sales.length ? 'Drawn from ' + film.basis + ' past ' + dayName(film.date) + 's' : ''].filter(Boolean).join('. ') : film.sales.length && !film.tables_known ? 'One figure is one sale. Where they sat was not written down.' : 'One figure is one sale.'

  return (
    <div className="sp rp" data-design={look.design} data-theme={look.theme} data-room="replay" data-next={film?.kind === 'next' || undefined}>
      <header className="sp-top">
        {!framed && <button type="button" className="sp-x" aria-label="Back to the phone" onClick={() => router.push(base + '/phone')}><ChevronLeft size={22} aria-hidden="true" /></button>}
        <h1>Time machine<small>{film ? dayLine(film) : failed ? '' : 'Finding the day'}</small></h1>
        {film && !flat && <button type="button" className="sp-x" aria-pressed={list} aria-label={list ? 'Show in 3D' : 'Show as a list'} onClick={() => { setPlaying(false); setAsList(v => !v) }}>{list ? <Box size={20} aria-hidden="true" /> : <List size={20} aria-hidden="true" />}</button>}
      </header>
      <Tabs at="replay" base={base} />
      <div className="sp-week"><button type="button" aria-label="The day before" disabled={i <= 0} onClick={() => { buzz(4); setDate(all[i - 1]) }}><ChevronLeft size={20} aria-hidden="true" /></button><b>{label}</b><button type="button" aria-label="The day after" disabled={i < 0 || i >= all.length - 1} onClick={() => { buzz(4); setDate(all[i + 1]) }}><ChevronRight size={20} aria-hidden="true" /></button></div>

      <div className="sp-main">
        {failed && <div className="sp-empty"><p>{failed === 'owner' ? 'Only the owner can see this.' : 'This did not load.'}</p>{failed === 'no' && <button type="button" className="sp-btn" onClick={() => void (days && date ? loadFilm(date).then(f => { if (f) { at.current = f.from; setFilm(f) } }) : loadDays())}>Try again</button>}</div>}
        {!failed && <div ref={box} className="sp-3d" hidden={list} data-ready={ready || undefined} role="application" tabIndex={list ? -1 : 0} aria-label="Your shop that day, in 3D. Arrow keys turn it. The list button shows the same as text.">
          <div className="rp-pins" aria-hidden="true"><div ref={soldEl} className="rp-sold"><b /><span /></div></div>
          {!ready && <p className="sp-wait">Building it</p>}
        </div>}
        {film && !list && !failed && <div className="rp-hud"><strong ref={clockEl} /><span ref={sumEl} />{o && <button type="button" ref={raceEl} className="rp-race" aria-label="Race against another day" onClick={() => { buzz(4); setRival(r => (r === 'usual' && film.best ? 'best' : film.usual ? 'usual' : 'best')) }} />}<small ref={crewEl} /></div>}
        {film && !list && !failed && note && <p className="rp-note">{note}</p>}
        {film && list && !failed && <div className="sp-list">
          {flat && <p className="sp-note">This phone cannot draw 3D, so here it is as a list.</p>}{note && film.kind === 'next' && <p className="sp-note">{note}.</p>}
          {stops.map(s => <div className="rp-row" key={s.label + s.at}><span><b>{s.label}</b><small>{clockOf(s.at)}</small></span><em>{s.say === clockOf(s.at) ? '' : s.say}</em></div>)}
          {hoursOf(film).map(h => <div className="rp-row" key={h.hour}><span><b>{h.name}</b><small>{(film.kind === 'next' ? 'about ' : '') + h.n + (h.n === 1 ? ' sale' : ' sales')}</small></span><em>{$(Math.round(h.sum))}</em></div>)}
          {film.shifts.map((s, n) => <div className="rp-row" key={s.name + n}><span><b>{s.name}</b><small>{film.kind === 'next' ? 'rostered' : 'on the clock'}</small></span><em>{clockOf(s.in)}</em></div>)}
        </div>}
      </div>

      {!film && !failed && !list && <div className="rp-deck" style={{ visibility: 'hidden' }} aria-hidden="true"><div className="rp-strip"><svg /><div className="rp-hours"><span>0</span></div></div><div className="rp-acts"><i className="rp-play" /></div></div>}
      {film && !failed && !list && <section className="rp-deck" aria-label="The film">
        <div className="rp-strip">
          <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><defs><clipPath id="rp-past"><rect ref={past} x="0" y="0" width="0" height="40" /></clipPath></defs>
            {[0, 1].map(k => <g key={k} className={k ? 'on' : undefined} clipPath={k ? 'url(#rp-past)' : undefined}>{bars.map((v, n) => v > 0 && <rect key={n} x={(n * 100) / bars.length + 0.25} width={100 / bars.length - 0.5} y={40 - v * 30} height={v * 30} rx=".6" />)}</g>)}
            {theirs && <polyline className="them" points={theirs} />}{mine && <polyline className="me" points={mine} />}
          </svg>
          <i ref={head} />
          <input ref={bar} type="range" min={film.from} max={film.to} step="1" defaultValue={film.from} aria-label="Time of day" onPointerDown={() => setPlaying(false)} onChange={e => { const v = Math.min(end, +e.target.value); at.current = v; paint() }} />
          <div className="rp-hours" aria-hidden="true">{[0, 0.5, 1].map(k => <span key={k}>{clockOf(Math.round((film.from + (film.to - film.from) * k) / 30) * 30)}</span>)}</div>
        </div>
        <div className="rp-acts">
          <button type="button" className="rp-play" aria-label={playing ? 'Pause' : 'Play the day'} onClick={() => { buzz(8); setPlaying(p => !p) }}>{playing ? <Pause size={24} fill="currentColor" aria-hidden="true" /> : at.current >= end - 0.5 && film.sales.length ? <RotateCcw size={22} strokeWidth={2.4} aria-hidden="true" /> : <Play size={24} fill="currentColor" aria-hidden="true" />}</button>
          <div className="rp-stops">{stops.map(s => <button type="button" key={s.label + s.at} onClick={() => jump(s.at)}><b>{s.label}</b><small>{s.say}</small></button>)}{top && top.date !== date && <button type="button" onClick={() => { buzz(6); setDate(top.date) }}><b>Your best day</b><small>{dateName(top.date)}, {$(Math.round(top.revenue))}</small></button>}{days?.next && date !== days.next && <button type="button" onClick={() => { buzz(6); setDate(days.next) }}><b>What comes next</b><small>{dayName(days.next)}</small></button>}</div>
        </div>
      </section>}
    </div>
  )
}
