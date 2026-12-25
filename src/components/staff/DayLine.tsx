'use client'
/**
 * TEAM-2 — DAY LINE: one row per person along the hours of the day, and under them what each hour has against what it needs. On a phone it is one
 * day at a time, swiped or tapped; from 820px the whole week runs sideways with the names held still. Shifts are the roster page's own: every
 * change goes back to it as an edit to the draft, saved and published with its own buttons.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointer, type ReactNode } from 'react'
import { at, between, cantWork, clock, dayName, dayShort, hourCells, hoursShown, landing, minuteOf, paidHours, retime, shortStretches, snap, STEP, timesOf, type Stretch } from '@/lib/staff/dayline'
import type { DayLineData } from '@/lib/staff/dayline-load'
import { COLS, inArea, type Col, type Row, type SortBy, type View } from '@/lib/staff/schedule-rows'
import { heldFast } from '@/lib/staff/shift-edits'
import type { ShiftEntry } from '@/lib/staff/roster'
import { naiveWall } from '@/lib/staff/roster-shape'
import { Bar, costWords, hatch, HourMarks, L, lines, place, plain, tight, usd } from './dayline-bits'
import { priceOf, ShortSheet } from './DayLineSheets'
import type { OpenSheet } from './ScheduleSheets'
import { btn } from './hr-ui'
import { ColCell } from './grid-bits'
import { initials } from '@/lib/staff/schedule-grid'
import { LOOKS, type Look } from '@/lib/staff/schedule-look'
import { CoverSheet, OwnerSheet } from './NeedsYou'
import type { RuleBreach } from './RosterRuleCheck'

export const WIDE = 820
const NAME = 158
/** How a bar says its times in the room it has. */
const wordsFor = (w: number, s: ShiftEntry): 'full' | 'tight' | false => (w > (s.confirmed_by_staff || s.locked ? 124 : 104) ? 'full' : w > 34 ? 'tight' : false)
type Sheet = { k: 'short'; date: string; s: Stretch } | { k: 'open'; id: string } | null
interface Held { id: string; grip: boolean; next: ShiftEntry; x: number; moved: boolean }


export default function DayLine({ look, data, zoom, days, day, onDay, rows, nobody, view, onSort, site, venue, shifts, breaches, dirty, still, editing, onChange, onPlace, onDraw, onReload, onSheet }: {
  look: Look; data: DayLineData; zoom: 'day' | 'week'; days: string[]; day: string; onDay: (d: string) => void; rows: Row[]; nobody: string[]; view: View; onSort: (k: SortBy) => void
  site: string | null; venue: string; shifts: ShiftEntry[]; breaches: RuleBreach[]; dirty: boolean; /** The panel is beside it: keep the scale, so nothing moves under the pointer. */ still: boolean; /** The shift on the panel. */ editing: string | null
  onChange: (next: ShiftEntry[], said?: string) => void; /** A click on an empty stretch, at that minute. */ onPlace: (staffId: string, day: string, minute: number, area: string | null) => void; /** Drawn from one minute to another. */ onDraw: (staffId: string, day: string, from: number, to: number, area: string | null) => void; onSheet: (s: OpenSheet) => void; /** 'wants' reads this view again; 'roster' reads the whole week. */ onReload: (what: 'wants' | 'roster') => void
}) {
  const [wide, setWide] = useState(false), [sheet, setSheet] = useState<Sheet>(null), [held, setHeld] = useState<Held | null>(null), [ask, setAsk] = useState<{ was: ShiftEntry; now: ShiftEntry; why: string[] } | null>(null), [cost, setCost] = useState(''), [now, setNow] = useState(() => new Date()), [room, setRoom] = useState(1000)
  useEffect(() => { const m = window.matchMedia(`(min-width:${WIDE}px)`), f = () => setWide(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t) }, [])
  const today = data.today, week = days[0], drawn = useMemo(() => (wide && zoom === 'week' ? days : [day]), [wide, zoom, days, day])
  useEffect(() => { setSheet(null); setAsk(null) }, [week])

  const near = data.check.near
  const r = useMemo(() => hoursShown(drawn, shifts, data.needs), [drawn, shifts, data])
  const wall = naiveWall(now.toISOString(), data.timezone)
  const cells = useMemo(() => new Map(days.map(d => { const n = data.needs.find(x => x.date === d), c = hourCells(d, r.from, r.to, shifts, n); return [d, { n, c, short: shortStretches(c) }] as const })), [days, data, shifts, r])

  // ── Changing a shift ──
  const change = useCallback((s: ShiftEntry, said?: string) => onChange(shifts.map(x => (x.id === s.id ? s : x)), said), [shifts, onChange])
  const priced = async (was: ShiftEntry, s: ShiftEntry) => { if (!data.pay) return s; const c = await priceOf(was, s); return { ...s, cost_cents: c?.now ?? 0 } }
  const drop = async (was: ShiftEntry, s: ShiftEntry) => {
    const p = data.people.find(x => x.id === s.staff_member_id), why = p ? landing(s, shifts, data.check, p) : []
    if (why.length) { setAsk({ was, now: s, why }); return }
    change(await priced(was, s), `${p?.first ?? 'That shift'}: ${dayShort(s.start_time.slice(0, 10))}, ${timesOf(s)}.`)
  }

  // ── Dragging (820px and wider): a mouse or pen picks a bar up at once; a finger holds for a moment, so scrolling still works. ──
  const stillRef = useRef(still); stillRef.current = still
  const swipeRef = useRef({ x: 0, y: 0 }), swipe = swipeRef.current, box = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null), hold = useRef<Held | null>(null), used = useRef(false), shownCols = editing ? [] : view.cols, left = NAME + shownCols.reduce((t, c) => t + COLS[c].slim, 0), full = NAME + view.cols.reduce((t, c) => t + COLS[c].slim, 0), px = zoom === 'week' && view.close ? 40 : Math.max(zoom === 'day' ? 26 : 8, (room - (still ? full : left) - 4) / drawn.length / (r.to - r.from)), dayW = (r.to - r.from) * px
  useEffect(() => { const el = box.current; if (!el) return; const f = () => { if (!stillRef.current) setRoom(el.clientWidth); if (zoom === 'day') el.scrollLeft = 0 }; f(); const o = new ResizeObserver(f); o.observe(el); return () => o.disconnect() }, [wide, still, zoom])
  const grab = (s: ShiftEntry, grip: boolean) => (e: RPointer<HTMLElement>) => {
    if (e.button !== 0 || heldFast(s)) return
    e.stopPropagation()
    const id = e.pointerId, x0 = e.clientX, y0 = e.clientY, sx = box.current?.scrollLeft ?? 0, touch = e.pointerType === 'touch'; let live = !touch, last = { x: x0, y: y0 }, raf = 0
    used.current = false
    const start = () => { live = true; hold.current = { id: s.id, grip, next: s, x: 0, moved: false }; setHeld(hold.current); setCost('') }
    const timer = touch ? setTimeout(start, 280) : undefined
    if (!touch) hold.current = { id: s.id, grip, next: s, x: 0, moved: false }
    const read = () => {
      const h = hold.current, t = track.current?.getBoundingClientRect(); if (!h || !t) return
      const dx = last.x - x0 + (box.current?.scrollLeft ?? 0) - sx, sd = s.start_time.slice(0, 10), a = minuteOf(sd, s.start_time), b = minuteOf(sd, s.end_time)
      let next: ShiftEntry
      if (grip) next = retime(s, s.start_time, at(sd, Math.min(a + 1440 - 15, Math.max(a + 60, snap(b + (dx / px) * 60)))))
      else {
        const di = Math.max(0, Math.min(drawn.length - 1, Math.floor((last.x - t.left) / dayW))), leftPx = drawn.indexOf(sd) * dayW + ((a - r.from * 60) / 60) * px + dx
        const m = Math.max(0, Math.min(1425, snap(r.from * 60 + ((leftPx - di * dayW) / px) * 60))), el = document.elementsFromPoint(last.x, last.y).map(x => (x as HTMLElement).closest?.('[data-person]')).find(Boolean) as HTMLElement | undefined
        const p = data.people.find(x => x.id === el?.dataset.person)
        next = { ...retime(s, at(drawn[di], m), at(drawn[di], m + b - a)), ...(p && p.id !== s.staff_member_id ? { staff_member_id: p.id, staff_name: p.name, staff_color: p.color || '#7FB897', confirmed_by_staff: false } : {}) }
      }
      if (next.start_time === h.next.start_time && next.end_time === h.next.end_time && next.staff_member_id === h.next.staff_member_id) return
      hold.current = { ...h, next, moved: true }; used.current = true; setHeld(hold.current)
    }
    const edge = () => { const bx = box.current?.getBoundingClientRect(); if (live && bx && hold.current?.moved) { const d = last.x > bx.right - 44 ? 12 : last.x < bx.left + left + 34 && last.x > bx.left ? -12 : 0; if (d && box.current) { box.current.scrollLeft += d; read() } } raf = requestAnimationFrame(edge) }
    const mv = (ev: PointerEvent) => { if (ev.pointerId !== id) return; last = { x: ev.clientX, y: ev.clientY }; if (!live) { if (Math.hypot(last.x - x0, last.y - y0) > 8) end(); return } if (hold.current?.moved || Math.hypot(last.x - x0, last.y - y0) > 5) read() }
    const stop = (ev: TouchEvent) => { if (live && touch) ev.preventDefault() }
    const end = () => { clearTimeout(timer); cancelAnimationFrame(raf); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', no); window.removeEventListener('touchmove', stop); window.removeEventListener('keydown', esc); hold.current = null; setHeld(null) }
    const up = (ev: PointerEvent) => { if (ev.pointerId !== id) return; const h = hold.current; end(); if (h?.moved && (h.next.start_time !== s.start_time || h.next.end_time !== s.end_time || h.next.staff_member_id !== s.staff_member_id)) void drop(s, h.next) }
    const no = () => end(), esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') end() }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', no); window.addEventListener('touchmove', stop, { passive: false }); window.addEventListener('keydown', esc); raf = requestAnimationFrame(edge)
  }
  // ── Drawing a new one: press an empty stretch of someone's row and drag. A mouse draws at once; a finger holds for a moment first, so the page still scrolls. ──
  const ink = useRef<HTMLDivElement>(null), stepMin = px < 20 && wide ? 30 : STEP, stopDraw = useRef<(() => void) | null>(null)
  useEffect(() => () => stopDraw.current?.(), [])
  const minuteAt = (el: HTMLElement, x: number) => { const b = el.getBoundingClientRect(); return r.from * 60 + ((x - b.left) / b.width) * (r.to - r.from) * 60 }
  const pen = (p: Row['p'], d: string, area: string | null) => (e: RPointer<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('[data-shift]')) return
    const el = e.currentTarget, id = e.pointerId, x0 = e.clientX, y0 = e.clientY, touch = e.pointerType === 'touch', m0 = minuteAt(el, x0); let live = !touch, moved = false, x = x0, raf = 0, hour = -1, span = { a: 0, b: 0 }
    used.current = false
    const paint = () => { raf = 0; const i = ink.current; if (!i) return
      const m = Math.max(0, Math.min(1440, minuteAt(el, x))), a = Math.floor(Math.min(m0, m) / stepMin) * stepMin, b = Math.max(a + stepMin, Math.ceil(Math.max(m0, m) / stepMin) * stepMin); span = { a, b }
      const box_ = el.getBoundingClientRect(), k = box_.width / ((r.to - r.from) * 60), left_ = box_.left + (a - r.from * 60) * k; i.style.display = 'flex'; i.style.transform = `translate(${left_}px, ${box_.top + 4}px)`; i.style.width = `${(b - a) * k}px`; i.style.height = `${box_.height - 8}px`; (i.firstChild as HTMLElement).textContent = between(a, b)
      const h = Math.floor((m > m0 ? b : a) / 60); if (touch && h !== hour) { if (hour >= 0) try { navigator.vibrate?.(8) } catch { /* no buzz */ } hour = h } }
    const timer = touch ? setTimeout(() => { live = true; used.current = true; try { navigator.vibrate?.(12) } catch { /* no buzz */ } paint() }, 300) : undefined
    const mv = (ev: PointerEvent) => { if (ev.pointerId !== id) return; x = ev.clientX; if (!live) { if (Math.hypot(x - x0, ev.clientY - y0) > 9) end(); return } if (!moved && Math.abs(x - x0) < 5) return; moved = true; used.current = true; if (!raf) raf = requestAnimationFrame(paint) }
    const hold_ = (ev: TouchEvent) => { if (live) ev.preventDefault() }
    const end = () => { clearTimeout(timer); cancelAnimationFrame(raf); if (ink.current) ink.current.style.display = 'none'; window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', no); window.removeEventListener('touchmove', hold_); window.removeEventListener('keydown', esc); stopDraw.current = null }
    const up = (ev: PointerEvent) => { if (ev.pointerId !== id) return; if (live && moved) { cancelAnimationFrame(raf); paint(); const s = span; end(); onDraw(p.id, d, s.a, s.b, area) } else if (live && touch) { end(); onPlace(p.id, d, m0, area) } else end() }
    const no = (ev: PointerEvent) => { if (ev.pointerId === id) end() }, esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { used.current = true; end() } }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', no); window.addEventListener('touchmove', hold_, { passive: false }); window.addEventListener('keydown', esc); stopDraw.current = end
  }
  const heldWas = held ? shifts.find(s => s.id === held.id) : undefined, heldKey = held?.moved ? JSON.stringify([held.next.start_time, held.next.end_time, held.next.staff_member_id]) : ''
  useEffect(() => {
    if (!heldKey || !data.pay || !heldWas || !held) return
    let on = true; setCost('…'); const t = setTimeout(() => void priceOf(heldWas, held.next).then(c => { if (on) setCost(c ? costWords(c.was, c.now) : '') }), 250)
    return () => { on = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- priced when it lands on a new time or person
  }, [heldKey])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once a week and size, never while someone is scrolling
  useLayoutEffect(() => { if (wide && box.current) { const i = drawn.indexOf(today), m = i >= 0 ? minuteOf(today, wall) : 0; box.current.scrollLeft = i < 0 ? 0 : i * dayW + Math.max(0, (Math.min(m, r.to * 60) - r.from * 60) / 60 - 2) * px } }, [wide, week, zoom, view.close])

  const open = data.open.filter(o => drawn.includes(o.start.slice(0, 10))), openShift = sheet?.k === 'open' ? data.open.find(o => o.id === sheet.id) : null
  const tapShift = (s: ShiftEntry) => { if (used.current) { used.current = false; return } onSheet({ k: 'shift', id: s.id }) }
  const badIds = new Set(breaches.map(b => b.shift_id).filter(Boolean)), rowH = wide ? 32 : 52, k = LOOKS[look], said = new Set(data.check.unavailable.map(x => x.staff_member_id))   // TEAM-7 — was 52 everywhere: a laptop showed five people in a day

  /** One person's (or the open row's) stretch of one day. */
  const lane = (d: string, row: Row) => {
    const p = row.p
    const away = data.away.filter(a => a.staff_id === p.id && d >= a.from && d <= a.to && !a.part).sort((a, b) => Number(a.asked) - Number(b.asked))[0], cant = cantWork(data.check.unavailable, p.id, d), bits = data.away.filter(a => a.staff_id === p.id && d === a.from && a.part)
    const mine = shifts.filter(s => s.staff_member_id === p.id && s.start_time.slice(0, 10) === d && (row.area === null || inArea(s, row.area))), other = near.filter(s => s.staff_member_id === p.id && s.start_time.slice(0, 10) === d), ghost = held?.moved && held.next.staff_member_id === p.id && held.next.start_time.slice(0, 10) === d ? held.next : null
    const inPx = (m: number) => (m / 60) * (wide ? px : 330 / (r.to - r.from))
    return <div key={'day' + d} data-testid="roster-cell" data-staff-id={p.id} data-availability={cant.length ? (cant.some(c => c.from <= 0 && c.to >= 1440) ? 'cannot' : 'part') : said.has(p.id) ? 'can' : undefined} data-leave={away ? (away.asked ? 'pending' : 'approved') : bits.length ? (bits[0].asked ? 'pending' : 'approved') : undefined} data-day={d} onPointerDown={p.gone ? undefined : pen(p, d, row.area)} onClick={e => { if (!used.current && !p.gone && !(e.target as HTMLElement).closest('[data-shift]')) onPlace(p.id, d, minuteAt(e.currentTarget, e.clientX), row.area); used.current = false }} title={wide && !p.gone ? `Drag to draw a shift for ${p.first}, or click for the usual length` : undefined} style={{ WebkitTouchCallout: 'none', userSelect: 'none', WebkitUserSelect: 'none', position: 'relative', height: rowH, width: wide ? dayW : '100%', flexShrink: 0, cursor: p.gone ? 'default' : wide ? 'crosshair' : 'pointer', borderLeft: wide ? '2px solid ' + L.line : undefined, boxSizing: 'border-box', ...lines(r) }}>
      {cant.map((c, i) => <span key={i} data-testid="roster-cant-work" data-staff-id={p.id} data-day={d} role="img" aria-label={`Can't work ${c.from === 0 && c.to === 1440 ? 'this day' : `${clock(c.from)} to ${clock(c.to)}`}`} style={{ position: 'absolute', top: 0, bottom: 0, ...place(c.from, c.to, r), background: hatch, pointerEvents: 'none' }}>{!mine.length && !away && inPx(Math.min(c.to, r.to * 60) - Math.max(c.from, r.from * 60)) > 84 && <span style={{ position: 'absolute', left: 6, bottom: 4, fontSize: 14, color: L.text, background: L.bg, borderRadius: 6, padding: '0 6px' }}>Can&apos;t work</span>}</span>)}
      {away && <span data-testid="roster-leave-bar" data-staff-id={p.id} data-day={d} data-status={away.asked ? 'pending' : 'approved'} style={{ position: 'absolute', inset: wide ? '2px 0' : '4px 0', borderRadius: 9, background: away.asked ? 'transparent' : 'rgba(217,130,43,.20)', border: `1.5px ${away.asked ? 'dashed' : 'solid'} ${L.amber}`, color: L.text, fontSize: 14, fontWeight: 600, display: 'flex', alignItems: mine.length ? 'flex-end' : 'center', paddingLeft: 8, pointerEvents: 'none' }}>{away.asked ? 'Asked for leave' : away.word}</span>}
      {bits.map((a, i) => <span key={'b' + i} data-testid="roster-leave-bar" data-staff-id={p.id} data-day={d} data-status={a.asked ? 'pending' : 'approved'} style={{ position: 'absolute', top: 2, bottom: 2, ...place(minuteOf(d, `${d}T${a.part!.from}`), minuteOf(d, `${d}T${a.part!.to}`), r), borderRadius: 8, background: 'rgba(217,130,43,.20)', border: `1.5px ${a.asked ? 'dashed' : 'solid'} ${L.amber}`, color: L.text, fontSize: 14, display: 'flex', alignItems: 'center', paddingLeft: 6, overflow: 'hidden', whiteSpace: 'nowrap', pointerEvents: 'none' }}>{a.asked ? 'Asked for leave' : a.word}</span>)}
      {other.map(s => <span key={s.id} title={`Already on elsewhere, ${timesOf(s)}`} style={{ position: 'absolute', top: 8, bottom: 8, ...place(minuteOf(d, s.start_time), minuteOf(d, s.end_time), r), borderRadius: 8, border: '1.5px dashed ' + L.muted, color: L.text, background: L.up, fontSize: 14, display: 'flex', alignItems: 'center', paddingLeft: 6, overflow: 'hidden', whiteSpace: 'nowrap', pointerEvents: 'none' }}>Elsewhere</span>)}
      {mine.map(s => <Bar key={s.id} s={s} day={d} r={r} bad={badIds.has(s.id)} words={wordsFor(inPx(minuteOf(d, s.end_time) - minuteOf(d, s.start_time)), s)} ghost={!!held?.moved && held.id === s.id} lit={editing === s.id} onTap={() => tapShift(s)} {...(wide && !heldFast(s) ? { onDown: grab(s, false), ...(px >= 10 ? { onGrip: grab(s, true) } : {}) } : {})} />)}
      {ghost && <Bar s={ghost} day={d} r={r} bad={false} words="tight" held />}
      {d === wall.slice(0, 10) && minuteOf(d, wall) > r.from * 60 && minuteOf(d, wall) < r.to * 60 && <span aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, left: place(minuteOf(d, wall), minuteOf(d, wall), r).left, borderLeft: '2px solid #E5533D', zIndex: 3, pointerEvents: 'none' }} />}
    </div>
  }
  const openLane = (d: string) => <div key={'open' + d} style={{ position: 'relative', height: rowH, width: wide ? dayW : '100%', flexShrink: 0, borderLeft: wide ? '2px solid ' + L.line : undefined, boxSizing: 'border-box', ...lines(r) }}>
    {data.open.filter(o => o.start.slice(0, 10) === d).map((o, i, all) => <button key={o.id} type="button" data-testid="shift-chip" data-shift-id={o.id} data-staff-id="open" data-day={d} data-start={o.start.slice(11, 16)} data-end={o.end.slice(11, 16)} onClick={() => setSheet({ k: 'open', id: o.id })} aria-label={`Open shift, ${dayName(d)}, ${timesOf({ start_time: o.start, end_time: o.end })}${o.asked ? `, ${o.asked} asked for it` : ''}`} style={{ ...plain, position: 'absolute', top: wide ? 3 + Math.min(i, 1) * 3 : all.length > 1 ? 2 + i * 6 : 4, height: wide ? 24 : 44, ...place(minuteOf(d, o.start), minuteOf(d, o.end), r), background: '#7A4A12', color: '#fff', borderRadius: 9, fontSize: 14, fontWeight: 600, padding: '0 6px', overflow: 'hidden', whiteSpace: 'nowrap', border: '1px dashed #F0B36A' }}>{wide && px > 16 ? timesOf({ start_time: o.start, end_time: o.end }) + (o.asked ? `, ${o.asked} asked` : '') : wide ? tight({ start_time: o.start, end_time: o.end }).join('-') : 'Open'}</button>)}
  </div>
  const roomy = !wide || px >= 17
  const strip = (d: string) => { const x = cells.get(d)!, w = 100 / Math.max(1, x.c.length); return <div key={'strip' + d} style={{ width: wide ? dayW : '100%', flexShrink: 0, borderLeft: wide ? '2px solid ' + L.line : undefined, boxSizing: 'border-box', fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
    {(['on', 'need'] as const).map(k => <div key={k} style={{ display: 'flex', height: 24, lineHeight: '24px' }} aria-hidden>{x.c.map(c => <span key={c.hour} style={{ width: `${w}%`, textAlign: 'center', fontWeight: k === 'on' ? 700 : 400, color: k === 'on' && c.short ? '#fff' : k === 'need' ? L.muted : L.text, background: k === 'on' && c.short ? '#A3420F' : undefined }}>{k === 'on' ? c.on : c.need === null ? '?' : c.need || ''}</span>)}</div>)}
  </div> }
  const shorts = (d: string): ReactNode => { const x = cells.get(d)!, n = x.n; return <div key={'short' + d} style={{ width: wide ? dayW : '100%', flexShrink: 0, boxSizing: 'border-box', padding: wide ? '4px 8px 8px' : '8px 0 0', borderLeft: wide ? '2px solid ' + L.line : undefined, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'flex-start' }}>
    {x.short.map(s => <button key={s.from} type="button" onClick={() => setSheet({ k: 'short', date: d, s })} style={{ ...btn(), minHeight: 44, borderColor: '#D9822B', borderWidth: 2, background: L.bg, color: L.text }}>{s.words}</button>)}
    {!x.short.length && <span style={{ fontSize: 14, color: L.muted, padding: '6px 0', lineHeight: 1.45 }}>{n?.hours ? 'Enough people every hour.' : n?.closed ?? 'What this day needed is not known.'}</span>}
  </div> }
  const sub = (x: Row) => view.cols.filter(c => c !== 'phone').map(c => (c === 'shifts' ? `${x.cells.shifts} ${x.count === 1 ? 'shift' : 'shifts'}` : (c === 'area' && !x.areas) || (c === 'agreed' && x.cells.agreed === 'not recorded') ? '' : x.cells[c] === 'not recorded' ? `${COLS[c].label.toLowerCase()} not recorded` : x.cells[c])).filter(Boolean).join(', ')
  const nameCell = (x: Row) => <button type="button" onClick={() => onSheet({ k: 'person', id: x.p.id })} aria-label={`${x.p.name}, ${x.cells.hours}, ${x.cells.agreed}${x.bad ? `, ${x.bad} to fix` : ''}`} style={{ ...plain, display: 'block', width: '100%', minHeight: wide ? 28 : 44, height: wide ? 28 : undefined, fontSize: 14, lineHeight: 1.35 }} className="m-tap-ok" data-testid="roster-person-name">
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: wide ? 13 : 15, fontWeight: wide ? 600 : 700 }}>{wide && <span aria-hidden style={{ width: 18, height: 18, flexShrink: 0, borderRadius: 9, background: k.up, boxShadow: `inset 0 0 0 1.5px ${x.p.color || k.muted}`, fontSize: 8.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{initials(x.p.name)}</span>}<span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.p.name}</span>{x.bad > 0 && <span style={{ background: k.stripes[0], color: '#1C2620', borderRadius: 99, padding: '0 6px', fontSize: wide ? 11 : 14, flexShrink: 0 }}>{wide ? x.bad : `${x.bad} to fix`}</span>}</span>
    {!wide && <span style={{ color: L.muted, display: 'block' }}>{sub(x)}{x.hours > 38 ? ' (over 38)' : ''}</span>}
  </button>
  const cols = (x: Row) => shownCols.map(c => wide ? <ColCell key={c} x={x} c={c} k={k} /> : <span key={c} title={COLS[c].help} style={{ width: COLS[c].wide, flexShrink: 0, boxSizing: 'border-box', padding: '0 6px', fontSize: 14, lineHeight: 1.3, color: c === 'hours' && x.hours > 38 ? 'var(--sk-over, #D9822B)' : c === 'hours' ? L.text : L.muted, fontWeight: c === 'hours' ? 700 : 400, alignSelf: 'center', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{c === 'phone' && /\d/.test(x.cells.phone) ? <a href={`tel:${x.cells.phone}`} style={{ color: L.text, display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>{x.cells.phone}</a> : x.cells[c]}</span>)
  const why = [...new Set(data.needs.map(n => n.why).filter(Boolean))], shortDays = days.filter(d => cells.get(d)!.short.length)
  const turn = (n: number) => { const i = days.indexOf(day) + n; if (days[i]) onDay(days[i]) }
  const stick = { position: 'sticky', left: 0, zIndex: 8, width: left, flexShrink: 0, background: L.bg, padding: wide ? '0 0 0 4px' : '4px 4px 4px 0', alignItems: 'center', display: 'flex', boxSizing: 'border-box', borderRight: '1px solid ' + L.line } as const

  const nobodyHere = <p style={{ fontSize: 15, padding: '8px 0' }}>{data.people.length ? 'Nobody fits what you picked above.' : <>Nobody is on your team yet. <a href="/dashboard/staff" style={{ color: 'inherit' }}>Add your staff first.</a></>}</p>
  // The shift on the panel is brought into view, once, without moving anything else.
  useEffect(() => {
    if (!editing) return
    const el = document.querySelector<HTMLElement>(`[data-line] [data-shift="${CSS.escape(editing)}"]`); if (!el) return
    const b = el.getBoundingClientRect(), bx = box.current
    // One day always fits, so it never slides; it is only a week that has to be moved along.
    if (bx) { const c = bx.getBoundingClientRect(), lo = c.left + left + 12; if (zoom === 'day') bx.scrollLeft = 0; else if (b.left < lo || b.right > c.right - 12) bx.scrollBy({ left: b.left - lo - Math.max(0, (c.right - lo - b.width) / 2) }); if (b.top < c.top + 60 || b.bottom > c.bottom - 60) bx.scrollBy({ top: b.top - c.top - c.height / 2 }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when another shift opens, not each time this one moves
  }, [editing, wide, still])
  return (
    <section data-line aria-label="Roster by person" style={{ background: L.bg, color: L.text, borderRadius: wide ? 8 : 14, border: '1px solid ' + L.line, padding: wide ? 0 : 12, fontSize: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: wide ? 0 : 8, padding: wide ? '3px 10px' : 0 }}>
        <p style={{ margin: 0, fontSize: wide ? 13.5 : 15, lineHeight: 1.45 }}>{shortDays.length ? <><b>Short on {shortDays.map(d => dayName(d)).join(', ').replace(/, ([^,]*)$/, ' and $1')}.</b> Tap a short stretch to see who is free.</> : data.needs_waiting ? 'Working out what each hour needs.' : data.needs.some(n => n.hours) ? <b>Every open hour has enough people.</b> : 'What each hour needs is not known for this week.'}</p>
      </div>

      {!wide ? <>
        <div data-testid="roster-grid" data-view="day" data-from={day} data-to={day} role="tablist" aria-label="Day" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 10 }}>{days.map(d => { const sh = cells.get(d)!.short.length > 0; return <button key={d} type="button" role="tab" aria-selected={d === day} aria-label={`${dayShort(d)}${sh ? ', short of people' : ''}`} onClick={() => onDay(d)} style={{ ...plain, textAlign: 'center', minHeight: 52, borderRadius: 10, fontSize: 14, lineHeight: 1.3, background: d === day ? '#2D5240' : L.up, color: d === day ? '#fff' : L.text, fontWeight: d === day ? 700 : 500, border: `2px solid ${sh ? L.amber : 'transparent'}` }}>{dayName(d).slice(0, 3)}<br />{Number(d.slice(8, 10))}</button> })}</div>
        <div onTouchStart={e => { swipe.x = e.touches[0].clientX; swipe.y = e.touches[0].clientY }} onTouchEnd={e => { const dx = e.changedTouches[0].clientX - swipe.x, dy = e.changedTouches[0].clientY - swipe.y; if (!used.current && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) turn(dx < 0 ? 1 : -1) }} style={{ touchAction: 'pan-y' }}>
          <h2 style={{ fontSize: 17, margin: '0 0 4px' }}>{dayName(day)}{day === today ? ', today' : ''}</h2>
          <HourMarks r={r} every={Math.max(2, Math.ceil((r.to - r.from) / 5))} />
          {open.length > 0 && <div style={{ background: 'rgba(217,130,43,.14)', borderRadius: 10, padding: '6px 0 2px', marginBottom: 8 }}><b style={{ fontSize: 15, padding: '0 8px' }}>{open.length} open {open.length === 1 ? 'shift' : 'shifts'}: {open.map(o => timesOf({ start_time: o.start, end_time: o.end }) + (o.asked ? ` (${o.asked} asked)` : '')).join(', ')}</b>{openLane(day)}</div>}
          {rows.map(x => { const p = x.p, on = shifts.filter(s => s.staff_member_id === p.id && s.start_time.slice(0, 10) === day && (x.area === null || inArea(s, x.area))); return <div key={x.key} data-person={p.id} style={{ borderTop: '1px solid ' + L.line, padding: '6px 0 8px' }}>
            {x.heading && <h3 style={{ fontSize: 15, margin: '4px 0 6px' }}>{x.heading}</h3>}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><div style={{ flex: 1, minWidth: 0 }}>{nameCell(x)}</div>{on.length > 0 && <span style={{ fontSize: 14, fontWeight: 600, textAlign: 'right', flexShrink: 0, maxWidth: '48%' }}>{on.map(s => timesOf(s)).join(', ')}</span>}</div>
            {lane(day, x)}
          </div> })}
          {!rows.length && nobodyHere}
          <div style={{ borderTop: '2px solid ' + L.line, paddingTop: 8 }}><span style={{ fontSize: 14, color: L.muted }}>People on each hour, then how many it needs</span>{strip(day)}<HourMarks r={r} every={Math.max(2, Math.ceil((r.to - r.from) / 5))} />{shorts(day)}</div>
        </div>
      </> : <div ref={box} data-testid="roster-grid" data-view={zoom === 'day' ? 'day' : 'hours'} data-from={drawn[0]} data-to={drawn[drawn.length - 1]} data-line-box data-day-box tabIndex={0} aria-label={zoom === 'day' ? 'The day, hour by hour.' : 'The week, hour by hour.'} style={{ overflow: 'auto', maxHeight: 'var(--roster-room, 78vh)', position: 'relative', overscrollBehaviorX: 'contain' }}>
        <div style={{ width: left + dayW * drawn.length }}>
          <div style={{ display: 'flex', position: 'sticky', top: 0, zIndex: 10, background: L.bg, borderBottom: '1px solid ' + L.line }}>
            <div style={{ ...stick, zIndex: 11, alignItems: 'flex-end' }}>{(['name', ...shownCols] as SortBy[]).map(c => { const on = view.sort === c, label = c === 'name' ? 'Name' : COLS[c as Col].short ?? COLS[c as Col].label; return <button key={c} type="button" data-testid="roster-sort" data-col={c} data-dir={on ? (view.down ? 'down' : 'up') : undefined} className="m-tap-ok" onClick={() => onSort(c)} aria-label={`Sort by ${c === 'name' ? 'name' : COLS[c as Col].say ?? label.toLowerCase()}`} aria-pressed={on} style={{ ...plain, width: c === 'name' ? NAME - 8 : COLS[c as Col].slim, flexShrink: 0, minHeight: 44, padding: c === 'name' ? 0 : '0 3px', fontSize: 11.5, lineHeight: 1.2, fontWeight: on ? 700 : 500, color: on ? L.text : L.muted, display: 'flex', alignItems: 'center', gap: 4 }}>{label}{on ? (view.down ? ' ↓' : ' ↑') : ''}</button> })}</div>
            <div ref={track} style={{ display: 'flex' }}>{drawn.map(d => <div key={d} style={{ width: dayW, flexShrink: 0, borderLeft: '2px solid ' + L.line, boxSizing: 'border-box' }}><b style={{ position: 'sticky', left: left + 8, display: 'inline-block', padding: '4px 8px 0', fontSize: 15 }}>{px * (r.to - r.from) < 118 ? `${dayName(d).slice(0, 3)} ${Number(d.slice(8, 10))}` : dayShort(d)}{d === today && dayW > 150 ? ', today' : ''}</b><HourMarks r={r} every={Math.max(2, Math.ceil(52 / px))} /></div>)}</div>
          </div>
          {data.open.length > 0 && <div style={{ display: 'flex', position: 'sticky', top: 52, zIndex: 9, background: L.bg }}><div style={{ ...stick, zIndex: 10, fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', boxShadow: 'inset 4px 0 0 ' + L.amber, paddingLeft: 12 }}>{data.open.length} open {data.open.length === 1 ? 'shift' : 'shifts'}</div><div style={{ display: 'flex', background: 'rgba(217,130,43,.14)' }}>{drawn.map(openLane)}</div></div>}
          {rows.map(x => <div key={x.key}>
            {x.heading && <div style={{ background: L.up }}><b style={{ position: 'sticky', left: 0, display: 'inline-block', padding: '6px 10px', fontSize: 15 }}>{x.heading}</b></div>}
            <div data-person={x.p.id} data-testid="roster-person-row" data-staff-id={x.p.id} style={{ display: 'flex', borderBottom: '1px solid ' + L.line, background: held?.moved && held.next.staff_member_id === x.p.id ? 'rgba(127,184,151,.12)' : undefined }}><div style={stick}><div style={{ width: NAME - 8, flexShrink: 0 }}>{nameCell(x)}</div>{cols(x)}</div>{drawn.map(d => lane(d, x))}</div>
          </div>)}
          {!rows.length && <div style={{ position: 'sticky', left: 0, width: room }}>{nobodyHere}</div>}
          <div style={{ position: 'sticky', bottom: 0, zIndex: 9, background: L.bg, borderTop: '2px solid ' + L.line }}>
            {roomy && <div style={{ display: 'flex' }}><div style={{ ...stick, zIndex: 10, lineHeight: '24px', padding: 0 }}><span>People on<br /><span style={{ color: L.muted }}>Needed</span></span></div>{drawn.map(strip)}</div>}
            <div style={{ display: 'flex' }}><div style={{ ...stick, zIndex: 10 }} />{drawn.map(shorts)}</div>
          </div>
        </div>
      </div>}
      {nobody.length > 0 && <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: '10px 0 0' }}>Nobody rostered in {nobody.join(', ')}.</p>}
      {why.length > 0 && <p style={{ fontSize: 14, color: L.muted, lineHeight: 1.5, margin: '10px 0 0' }}>How many are needed comes from {why.join('; ')}. <a href="/dashboard/staff/rules" style={{ color: L.text, display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>Change your cover rules</a></p>}

      <div ref={ink} data-ink aria-hidden style={{ display: 'none', position: 'fixed', left: 0, top: 0, zIndex: 1100, pointerEvents: 'none', borderRadius: 9, background: '#3B6B54', border: '1.5px solid #9AD0B2', boxShadow: '0 8px 22px rgba(0,0,0,.45)', boxSizing: 'border-box', alignItems: 'center', justifyContent: 'center', willChange: 'transform' }}><b style={{ background: '#E8EDE7', color: '#16211b', borderRadius: 8, padding: '3px 9px', fontSize: 14, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }} /></div>
      {held?.moved && heldWas && (() => { const p = data.people.find(x => x.id === held.next.staff_member_id), w = p ? landing(held.next, shifts, data.check, p) : []; return <div role="status" style={{ position: 'fixed', left: '50%', bottom: 20, transform: 'translateX(-50%)', zIndex: 1100, background: '#16211b', color: '#E8EDE7', border: `2px solid ${w.length ? L.amber : '#7FB897'}`, borderRadius: 14, padding: '10px 16px', fontSize: 15, lineHeight: 1.45, maxWidth: 'min(560px, 92vw)', pointerEvents: 'none' }}><b>{p?.first}, {dayShort(held.next.start_time.slice(0, 10))}, {timesOf(held.next)}</b>{cost ? `. ${cost[0].toUpperCase()}${cost.slice(1)}` : ''}<br />{w.length ? w.join(' ') : `${paidHours(held.next)} hours. Nothing in the way.`}</div> })()}
      {ask && <OwnerSheet title="Put it there?" onClose={() => setAsk(null)}>
        <p style={{ fontSize: 15.5 }}>{ask.now.staff_name}, {dayShort(ask.now.start_time.slice(0, 10))}, {timesOf(ask.now)}.</p>{ask.why.map(w => <p key={w} style={{ fontSize: 15, borderLeft: '3px solid ' + L.amber, paddingLeft: 10 }}>{w}</p>)}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}><button type="button" style={{ ...btn(true), flex: 1, minHeight: 48 }} onClick={() => setAsk(null)}>Put it back</button><button type="button" style={{ ...btn(), flex: 1, minHeight: 48 }} onClick={() => { const a = ask; setAsk(null); void priced(a.was, a.now).then(s => change(s, 'Moved.')) }}>Put it there anyway</button></div>
      </OwnerSheet>}
      {sheet?.k === 'short' && <ShortSheet date={sheet.date} s={sheet.s} role={data.needs.find(n => n.date === sheet.date)?.hours?.find(h => h.hour * 60 === sheet.s.from)?.role ?? null} data={data} shifts={shifts} site={site} onClose={() => setSheet(null)} onAdd={(id, start, end, brk, role, cents) => {
        const p = data.people.find(x => x.id === id)!, s: ShiftEntry = { id: crypto.randomUUID(), staff_member_id: id, staff_name: p.name, staff_color: p.color || '#7FB897', outlet_id: site, area_id: null, area_name: null, role: role ?? (p.job === 'No job set' ? null : p.job), start_time: start, end_time: end, break_minutes: brk, hours: 0, cost_cents: cents ?? 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' }
        setSheet(null); onChange([...shifts, { ...s, hours: paidHours(s) }], `${p.first} is on your draft, ${timesOf(s)}${cents !== null ? `, ${usd(cents)}` : ''}. Not saved yet.`)
      }} />}
      {openShift && (data.owner && !dirty ? <CoverSheet id={openShift.id} venue={venue} onClose={() => setSheet(null)} onChanged={async () => onReload('roster')} /> : <OwnerSheet title={`Open shift, ${dayShort(openShift.start.slice(0, 10))}`} onClose={() => setSheet(null)}><p style={{ fontSize: 15.5, lineHeight: 1.5 }}>{timesOf({ start_time: openShift.start, end_time: openShift.end })}{openShift.role ? `, ${openShift.role}` : ''}. {openShift.asked ? `${openShift.asked} asked for it.` : 'Nobody has asked for it yet.'}</p><p style={{ fontSize: 15, lineHeight: 1.5, color: L.muted }}>{data.owner ? 'You have changes that are not saved. Save the draft first, then fill this one, so neither is lost.' : 'The owner decides who gets an open shift.'}</p></OwnerSheet>)}
    </section>
  )
}
