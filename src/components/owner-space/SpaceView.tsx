'use client'
/**
 * ARIA-PHONE-6 — the shop, the shelf and the week in 3D. The picture is only ever a way to see real rows: everything in it can also be read as a list, which is
 * what a phone without 3D, and a screen reader, get. It looks and never changes anything: bills are changed at the till, stock in Stock.
 */
import './space.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Box, ChevronLeft, ChevronRight, List, X } from 'lucide-react'
import { useReader } from '@/lib/query/use-read'
import { canUseWebGL } from '@/lib/webgl/webgl-support'
import { needsYou, isBusy } from '@/components/venue/venue-rules'
import { readSaved } from '@/lib/owner-phone/layout'
import { buzz, reduced } from '@/lib/owner-phone/motion'
import { count, dateName, dayName, groupsOf, hourName, isLow, onShelf, satFor, type BillLine, type Room, type ShelfItem, type ShopRow, type Week } from '@/lib/owner-phone/space'
import type { Look } from './stage'
import type { Limits, View } from './turn'

type Shop = { rows: ShopRow[] }
type Shelf = { items: ShelfItem[]; uncounted: number }
type WeekData = Week & { today: string; hour_now: number | null }
type Data = Shop | Shelf | WeekData
type Turn = ReturnType<typeof import('./turn').turnable>
interface Scene { show: (d: Data, pick: string | null, group: string | null) => void; look: (v: View) => boolean | void; tap: (x: number, y: number, v: View) => string | null; face?: (key: string) => number | null; close: () => void }

const $ = (n: number) => '$' + n.toLocaleString('en-AU', Number.isInteger(n) ? undefined : { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const NAME: Record<Room, string> = { shop: 'My shop', shelf: 'Shelf', sales: 'Sales' }
const START: Record<Room, View> = { shop: { turn: 0.42, lift: 0.98, zoom: 1.2, x: 0, z: 0 }, shelf: { turn: 0, lift: 0.1, zoom: 1, x: 0, z: 0 }, sales: { turn: 0.5, lift: 0.62, zoom: 1.1, x: 0, z: 0 } }
// The room has two walls: it turns as far as they let you see in. The shelf turns for ever.
const LIMITS: Record<Room, Limits> = { shop: { turn: [0.1, 1.46], lift: [0.25, 1.5], zoom: [1, 4], slide: [5, 5] }, shelf: { lift: [-0.12, 0.6], zoom: [0.8, 2.2] }, sales: { lift: [0.16, 1.5], zoom: [0.8, 3], slide: [3, 3] } }
const tableName = (r: ShopRow) => r.display_name || (/^\d+$/.test(r.name) ? 'Table ' + r.name : r.name)
const isTable = (r: ShopRow) => (r.element_type ?? 'table') === 'table'

/** The same design and light as the phone this opened on. */
function useLook(bid: string): Look & { design: string; theme: string } {
  const [l, set] = useState({ dark: false, green: false, ink: '#1d1830', accent: '#6a45dd', design: 'pearl', theme: 'light' })
  useLayoutEffect(() => {
    let raw: string | null = null; try { raw = localStorage.getItem('aria_phone_' + bid + '_os') } catch { /* private window: the usual */ }
    const s = readSaved(raw), mq = window.matchMedia('(prefers-color-scheme:dark)')
    const go = () => { const dark = s.theme === 'dark' || (s.theme === 'auto' && mq.matches), green = s.design !== 'pearl'; set({ dark, green, ink: dark ? '#f3effc' : '#1d1830', accent: green ? '#14a39c' : '#7d57ea', design: s.design, theme: dark ? 'dark' : 'light' }) }
    go(); mq.addEventListener('change', go); return () => mq.removeEventListener('change', go)
  }, [bid])
  return l
}

async function open(room: Room, canvas: HTMLCanvasElement, w: number, h: number, look: Look, pins: HTMLElement, redraw: () => void, still: boolean): Promise<Scene> {
  if (room === 'shop') {
    const { openFloor, spotsOf } = await import('@/components/pos/till-next/floor-scene'), f = openFloor(canvas, w, h); let spots: { id: string; x: number; z: number }[] = []
    return {
      show: d => { const rows = (d as Shop).rows; f.draw(rows); spots = spotsOf(rows).filter(s => s.kind === 'table').map(s => ({ id: s.row.id, x: s.x, z: s.z })) },
      look: v => { f.look(v, look.dark ? 1.25 : 1.7); for (const s of spots) { const e = pins.querySelector<HTMLElement>('[data-id="' + s.id + '"]'); if (!e) continue; const p = f.where(s.x, 1.25, s.z); e.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px,0) translate(-50%,-100%)'; e.style.visibility = p.seen ? 'visible' : 'hidden' } },
      tap: (x, y) => { let best: string | null = null, near = 62; for (const s of spots) { const p = f.where(s.x, 0.6, s.z), d = Math.hypot(p.x - x, p.y - y); if (d < near) { near = d; best = s.id } } return best },
      close: f.close,
    }
  }
  if (room === 'shelf') {
    const { openShelf } = await import('./shelf-scene'), s = openShelf(canvas, w, h, look, redraw); let was: unknown = null, group: unknown = 0
    return { show: (d, pick, g) => { if (was !== d || group !== g) { was = d; group = g; s.fill(onShelf((d as Shelf).items, g).items) } s.pick((d as Shelf).items.find(i => i.id === pick) ?? null) }, look: s.look, tap: (x, y, v) => s.at(x, y, v)?.id ?? null, face: k => s.pick({ id: k } as ShelfItem), close: s.close }
  }
  const { openWeek } = await import('./week-scene'), k = openWeek(canvas, w, h, look); let was: unknown = null
  const read = (p: string | null) => { const [date, hour] = (p ?? '').split('|'); return p ? { date, hour: +hour } : null }
  return { show: (d, pick) => { if (was !== d) { was = d; k.build(d as WeekData) } k.pick(read(pick)) }, look: v => k.look(v, still), tap: (x, y) => { const b = k.at(x, y); return b ? b.date + '|' + b.hour : null }, close: k.close }
}

export default function SpaceView({ room, business }: { room: Room; business: { id: string; slug: string; name: string } }) {
  const router = useRouter(), read = useReader(), look = useLook(business.id), base = '/owner/' + business.slug
  const [data, setData] = useState<Data | null>(null), [failed, setFailed] = useState<'' | 'no' | 'owner'>(''), [asList, setAsList] = useState(false), [flat, setFlat] = useState(false), [picked, setPicked] = useState<string | null>(null), [group, setGroup] = useState<string | null>(null), [back, setBack] = useState(0), [ready, setReady] = useState(false)
  const box = useRef<HTMLDivElement>(null), pins = useRef<HTMLDivElement>(null), turn = useRef<Turn | null>(null), scene = useRef<Scene | null>(null), now = useRef<{ data: Data | null; picked: string | null; group: string | null }>({ data: null, picked: null, group: null })
  const framed = typeof window !== 'undefined' && window.self !== window.top

  const load = useCallback(async (quiet = false) => {
    try { const d = await read<Data>('/api/owner/space?business_id=' + encodeURIComponent(business.id) + '&see=' + room + (room === 'sales' ? '&back=' + back : ''), { what: NAME[room].toLowerCase(), fresh: true, quiet: true }); setData(was => (quiet && JSON.stringify(was) === JSON.stringify(d) ? was : d)); setFailed('') }
    catch (e) { if (!quiet) setFailed(/403|owner/i.test(String((e as Error)?.message)) ? 'owner' : 'no') }
  }, [read, business.id, room, back])
  useEffect(() => { void load() }, [load])
  // the floor is live: it looks again while it is being looked at
  useEffect(() => { if (room === 'sales') return; const t = window.setInterval(() => { if (!document.hidden) void load(true) }, room === 'shop' ? 15_000 : 60_000); return () => window.clearInterval(t) }, [load, room])
  useEffect(() => { if (!canUseWebGL()) setFlat(true) }, [])

  const has = !!data && (room === 'shop' ? (data as Shop).rows.length > 0 : room === 'shelf' ? (data as Shelf).items.length > 0 : (data as WeekData).top > 0), list = asList || flat
  const draws = has && !list
  useEffect(() => {
    if (!draws || !box.current || !pins.current) return
    let off = false, w = 0, closeAll = () => {}
    const el = box.current, still = reduced()
    const go = async () => {
      closeAll(); setReady(false)
      const r = el.getBoundingClientRect(), canvas = document.createElement('canvas'); w = r.width; if (!r.width || !r.height) return
      el.prepend(canvas); const kept = turn.current ? { ...turn.current.view } : START[room]
      let gone = false; closeAll = () => { gone = true; turn.current?.close(); turn.current = null; scene.current?.close(); scene.current = null; canvas.remove() }
      try {
        const [{ turnable }, s] = await Promise.all([import('./turn'), open(room, canvas, r.width, r.height, look, pins.current!, () => turn.current?.wake(), still)])
        if (gone || off) { s.close(); return }
        scene.current = s; s.show(now.current.data!, now.current.picked, now.current.group)
        const t = turn.current = turnable(el, kept, LIMITS[room], { still, speed: room === 'shelf' ? 0.0062 : 0.008, draw: v => { if (s.look(v)) t.wake() }, tap: (x, y) => { const k = s.tap(x, y, t.view); if (k) buzz(6); setPicked(k) } })
        canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!gone) setFlat(true) })
        setReady(true)
      } catch { closeAll(); setFlat(true) }
    }
    void go()
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (w && Math.abs(r.width - w) > 2) void go() }); ro.observe(el)
    return () => { off = true; ro.disconnect(); closeAll() }
  }, [draws, room, look])
  useLayoutEffect(() => { now.current = { data, picked, group }; if (data && scene.current) { scene.current.show(data, picked, group); turn.current?.wake() } }, [data, picked, group])

  const go = (k: string) => { setPicked(k); const a = scene.current?.face?.(k); if (a != null && turn.current) { const t = turn.current.view.turn; turn.current.to({ turn: t + Math.atan2(Math.sin(a - t), Math.cos(a - t)) }) } }
  const shop = room === 'shop' && data ? (data as Shop).rows : [], tables = useMemo(() => shop.filter(isTable), [shop]), shelf = room === 'shelf' && data ? (data as Shelf) : null, week = room === 'sales' && data ? (data as WeekData) : null
  const on = useMemo(() => (shelf ? onShelf(shelf.items, group) : null), [shelf, group]), groups = useMemo(() => (shelf ? groupsOf(shelf.items) : []), [shelf]), low = shelf ? shelf.items.filter(isLow).length : 0
  const clock = Date.now(), busy = tables.filter(t => isBusy(t.status)), owing = busy.reduce((a, t) => a + (t.sale_total ?? 0), 0), open_ = (href: string) => router.push(href)

  const said = !data ? '' : room === 'shop' ? (tables.length ? (busy.length ? busy.length + ' of ' + tables.length + ' tables taken' + (owing ? ', ' + $(owing) + ' on open bills' : '') : 'All ' + tables.length + ' tables are free') : '')
    : shelf ? (shelf.items.length ? (low ? low + (low === 1 ? ' item is low or out' : ' items are low or out') : 'Nothing is low') + (on && on.of > on.items.length ? '. Showing ' + on.items.length + ' of ' + on.of + ', pick a group for the rest' : '') : '')
      : week ? (week.total ? $(Math.round(week.total)) + ' in 7 days' + (week.best ? '. Busiest: ' + dayName(week.best.date, 'short') + ' ' + hourName(week.best.hour) : '') : 'No sales in these 7 days') : ''
  const t = picked && room === 'shop' ? tables.find(r => r.id === picked) : null, item = picked && shelf ? shelf.items.find(i => i.id === picked) : null, hour = picked && week ? picked.split('|') : null

  return (
    <div className="sp" data-design={look.design} data-theme={look.theme} data-room={room}>
      <header className="sp-top">
        {!framed && <button type="button" className="sp-x" aria-label="Back to the phone" onClick={() => open_(base + '/phone')}><ChevronLeft size={22} aria-hidden="true" /></button>}
        <h1>{NAME[room]}<small>{failed && !data ? '' : data ? said : 'Looking'}</small></h1>
        {has && !flat && <button type="button" className="sp-x" aria-pressed={list} aria-label={list ? 'Show in 3D' : 'Show as a list'} onClick={() => { setPicked(null); setAsList(v => !v) }}>{list ? <Box size={20} aria-hidden="true" /> : <List size={20} aria-hidden="true" />}</button>}
      </header>
      <nav className="sp-tabs" aria-label="3D rooms">{(['shop', 'shelf', 'sales'] as const).map(r => <button type="button" key={r} aria-current={r === room ? 'page' : undefined} onClick={() => { if (r !== room) { buzz(4); router.replace(base + '/space/' + r) } }}>{NAME[r]}</button>)}</nav>
      {shelf && shelf.items.length > 0 && <div className="sp-chips" role="group" aria-label="Show">{[['All', null], ...(low ? [['Low', 'low']] : []), ...(groups.length > 1 ? groups.map(g => [g, g]) : [])].map(([n, g]) => <button type="button" key={g ?? 'all'} aria-pressed={group === g} onClick={() => { buzz(4); setPicked(null); setGroup(g as string | null) }}>{n}</button>)}</div>}
      {week && <div className="sp-week"><button type="button" aria-label="The week before" disabled={back >= 26} onClick={() => { setPicked(null); setBack(b => b + 1) }}><ChevronLeft size={20} aria-hidden="true" /></button><b>{back ? dateName(week.days[0].date) + ' to ' + dateName(week.days[6].date) : 'Last 7 days'}</b><button type="button" aria-label="The week after" disabled={!back} onClick={() => { setPicked(null); setBack(b => Math.max(0, b - 1)) }}><ChevronRight size={20} aria-hidden="true" /></button></div>}

      <div className="sp-main">
        {failed && !data && <div className="sp-empty"><p>{failed === 'owner' ? 'Only the owner can see this.' : 'This did not load.'}</p>{failed === 'no' && <button type="button" className="sp-btn" onClick={() => void load()}>Try again</button>}</div>}
        {data && !has && <div className="sp-empty"><p>{room === 'shop' ? 'Your floor has no tables yet. Draw it once and it stands here in 3D.' : room === 'shelf' ? 'No product counts its stock yet' + (shelf?.uncounted ? ' (' + shelf.uncounted + ' do not)' : '') + '. Turn on stock counting for a product and it stands here.' : 'No sales in these 7 days.'}</p>{room !== 'sales' && <button type="button" className="sp-btn" onClick={() => open_(room === 'shop' ? '/dashboard/bookings' : '/dashboard/inventory')}>{room === 'shop' ? 'Open bookings and tables' : 'Open stock'}</button>}</div>}
        <div ref={box} className="sp-3d" hidden={!draws} data-ready={ready || undefined} role="application" tabIndex={draws ? 0 : -1} aria-label={NAME[room] + ' in 3D. Arrow keys turn it, plus and minus zoom. The list button shows the same as text.'}>
          <div ref={pins} className="sp-pins">{room === 'shop' && tables.map(r => { const b = isBusy(r.status), s = b ? satFor(r, clock) : null; return <button type="button" key={r.id} data-id={r.id} data-busy={b || undefined} data-needs={needsYou(r, clock) || undefined} aria-pressed={picked === r.id} tabIndex={-1} onPointerDown={e => e.stopPropagation()} onClick={() => { buzz(6); setPicked(r.id) }}><b>{r.display_name || r.name}</b>{b && <span>{r.sale_total !== null ? $(r.sale_total) : s ?? 'Taken'}</span>}</button> })}</div>
          {!ready && <p className="sp-wait">Building it</p>}
        </div>
        {has && list && <div className="sp-list">
          {flat && <p className="sp-note">This phone cannot draw 3D, so here it is as a list.</p>}
          {room === 'shop' && tables.map(r => <button type="button" key={r.id} onClick={() => setPicked(r.id)}><span><b>{tableName(r)}</b><small>{[r.seats ? r.seats + ' seats' : '', isBusy(r.status) ? satFor(r, clock) ?? 'Taken' : 'Free'].filter(Boolean).join(', ')}</small></span><em>{r.sale_total !== null ? $(r.sale_total) : ''}</em></button>)}
          {on?.items.map(i => <button type="button" key={i.id} data-low={isLow(i) || undefined} onClick={() => setPicked(i.id)}><span><b>{i.name}</b><small>{i.group ?? 'No group'}</small></span><em>{count(i.stock)}</em></button>)}
          {week && week.days.flatMap(d => Object.entries(d.by_hour).filter(([, v]) => v > 0).sort((a, b) => +a[0] - +b[0]).map(([h, v]) => <button type="button" key={d.date + h} onClick={() => setPicked(d.date + '|' + h)}><span><b>{dayName(d.date)}</b><small>{hourName(+h)}</small></span><em>{$(Math.round(v))}</em></button>))}
        </div>}
      </div>

      {(t || item || hour) && <section className="sp-sheet" role="dialog" aria-label={t ? tableName(t) : item ? item.name : 'That hour'}>
        <button type="button" className="sp-x" aria-label="Close" onClick={() => setPicked(null)}><X size={20} aria-hidden="true" /></button>
        {t && <><h2>{tableName(t)}</h2><p>{[t.seats ? t.seats + ' seats' : null, t.section ?? t.seating_area, isBusy(t.status) ? (satFor(t, clock) ? 'here for ' + satFor(t, clock) : 'taken') : t.status === 'cleaning' ? 'being cleaned' : 'free'].filter(Boolean).join(', ')}</p>
          {needsYou(t, clock) && <p className="sp-warn">They have been sitting for {satFor(t, clock)} and nothing is on the bill.</p>}
          {t.sale_total !== null ? <Lines lines={t.lines} total={t.sale_total} /> : <p>{isBusy(t.status) ? 'There is no open bill on this table.' : 'Nobody is sitting here.'}</p>}</>}
        {item && <><h2>{item.name}</h2><p>{[item.group, item.price !== null ? $(item.price) + ' each' : null].filter(Boolean).join(', ')}</p>
          <div className="sp-two"><div data-low={isLow(item) || undefined}><b>{item.stock <= 0 ? '0' : Number.isInteger(item.stock) ? item.stock.toLocaleString('en-AU') : item.stock.toFixed(1)}</b><span>on hand</span></div><div><b>{item.reorder_at > 0 ? item.reorder_at.toLocaleString('en-AU') : 'Not set'}</b><span>order again at</span></div></div>
          <div className="sp-acts"><button type="button" className="sp-btn" onClick={() => open_('/dashboard/reorder')}>Order more</button><button type="button" className="sp-btn plain" onClick={() => open_('/dashboard/inventory')}>Open stock</button></div></>}
        {hour && week && <Hour key={picked} bid={business.id} date={hour[0]} hour={+hour[1]} week={week} />}
      </section>}
      {shelf && on && !picked && draws && ready && low > 0 && group === null && <button type="button" className="sp-next" onClick={() => { const l = on.items.filter(isLow); go(l[0].id) }}>Turn to what is low</button>}
    </div>
  )
}

const Lines = ({ lines, total }: { lines: BillLine[]; total: number }) => <><ul className="sp-lines">{lines.map((l, i) => <li key={i}><span>{l.qty === 1 ? '' : (Number.isInteger(l.qty) ? l.qty : l.qty.toFixed(2)) + ' × '}{l.name}</span><em>{$(l.total)}</em></li>)}</ul><p className="sp-sum"><span>On the bill</span><b>{$(total)}</b></p></>
function Hour({ bid, date, hour, week }: { bid: string; date: string; hour: number; week: Week }) {
  const read = useReader(), [d, set] = useState<{ items: BillLine[]; sales: number } | null>(null), [bad, setBad] = useState(false), day = week.days.find(x => x.date === date), v = day?.by_hour[hour] ?? 0
  const load = useCallback(() => { setBad(false); read<{ items: BillLine[]; sales: number }>('/api/owner/space?business_id=' + encodeURIComponent(bid) + '&see=sold&date=' + date + '&hour=' + hour, { what: 'what sold', quiet: true }).then(set, () => setBad(true)) }, [read, bid, date, hour])
  useEffect(load, [load])
  return <><h2>{$(Math.round(v))}<small>{dayName(date)} {dateName(date)}, {hourName(hour)}</small></h2>
    <p>{day && day.revenue > 0 ? Math.round((v / day.revenue) * 100) + '% of that day' : ''}{d ? (day && day.revenue > 0 ? ', ' : '') + d.sales + (d.sales === 1 ? ' sale' : ' sales') : ''}</p>
    {bad ? <p>What sold did not load. <button type="button" className="sp-link" onClick={load}>Try again</button></p> : !d ? <p>Looking up what sold</p> : d.items.length ? <ul className="sp-lines">{d.items.slice(0, 6).map(i => <li key={i.name}><span>{(Number.isInteger(i.qty) ? i.qty : i.qty.toFixed(2)) + ' × ' + i.name}</span><em>{$(i.total)}</em></li>)}</ul> : <p>These sales have no items written down.</p>}</>
}
