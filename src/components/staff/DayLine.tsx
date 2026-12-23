'use client'
/**
 * TEAM-2 — DAY LINE: one row per person along the hours of the day, and under them what each hour has against what it needs. On a phone it is one
 * day at a time, swiped or tapped; from 820px the whole week runs sideways with the names held still. Shifts are the roster page's own: every
 * change goes back to it as an edit to the draft, saved and published with its own buttons.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointer, type ReactNode } from 'react'
import { at, cantWork, clock, dayName, dayShort, hourCells, hoursShown, landing, minuteOf, paidHours, retime, shortStretches, snap, timesOf, weekHours, type Stretch } from '@/lib/staff/dayline'
import type { DayLineData, LinePerson } from '@/lib/staff/dayline-load'
import { hoursAgainst, isOver, isUnder } from '@/lib/staff/hours-wanted'
import type { ShiftEntry } from '@/lib/staff/roster'
import { naiveWall } from '@/lib/staff/roster-shape'
import { Bar, costWords, hatch, HourMarks, L, lines, place, plain, usd } from './dayline-bits'
import { PersonSheet, priceOf, ShiftSheet, ShortSheet } from './DayLineSheets'
import { btn } from './hr-ui'
import { CoverSheet, OwnerSheet } from './NeedsYou'
import type { RuleBreach } from './RosterRuleCheck'

export const WIDE = 820
type Prefs = { group: boolean; sort: 'on' | 'name' | 'short'; job: boolean; hours: boolean; count: boolean; close: boolean }
const PREFS: Prefs = { group: false, sort: 'on', job: true, hours: true, count: false, close: true }, KEY = 'aria.dayline.view'
type Sheet = { k: 'shift'; id: string; give?: boolean } | { k: 'person'; id: string } | { k: 'short'; date: string; s: Stretch } | { k: 'open'; id: string } | { k: 'view' } | null
interface Held { id: string; grip: boolean; next: ShiftEntry; x: number; moved: boolean }

export default function DayLine({ data, failed, days, site, venue, shifts, breaches, dirty, onChange, onEdit, onAdd, onReload }: {
  data: DayLineData | null; failed: boolean; days: string[]; site: string | null; venue: string; shifts: ShiftEntry[]; breaches: RuleBreach[]; dirty: boolean
  onChange: (next: ShiftEntry[], said?: string) => void; onEdit: (s: ShiftEntry) => void; onAdd: (staffId: string, day: string) => void; /** 'wants' reads this view again; 'roster' reads the whole week. */ onReload: (what: 'wants' | 'roster') => void
}) {
  const [wide, setWide] = useState(false), [day, setDay] = useState(days[0]), [sheet, setSheet] = useState<Sheet>(null), [pref, setPref] = useState<Prefs>(PREFS), [held, setHeld] = useState<Held | null>(null), [ask, setAsk] = useState<{ was: ShiftEntry; now: ShiftEntry; why: string[] } | null>(null), [cost, setCost] = useState(''), [now, setNow] = useState(() => new Date())
  useEffect(() => { const m = window.matchMedia(`(min-width:${WIDE}px)`), f = () => setWide(m.matches); f(); m.addEventListener('change', f); try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>; setPref(p => ({ ...p, ...v })) } catch { /* keep the usual view */ } return () => m.removeEventListener('change', f) }, [])
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t) }, [])
  const choose = (v: Partial<Prefs>) => setPref(p => { const n = { ...p, ...v }; try { localStorage.setItem(KEY, JSON.stringify(n)) } catch { /* not kept */ } return n })
  const today = data?.today ?? '', week = days[0]
  // A new week, or the first answer.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `days` is a new array on every render of the page; `week` stands for it
  useEffect(() => { setDay(days.includes(today) ? today : days[0]); setSheet(null); setAsk(null) }, [week, today])

  const near = useMemo(() => data?.check.near ?? [], [data])
  const r = useMemo(() => hoursShown(wide ? days : [day], shifts, data?.needs ?? []), [wide, days, day, shifts, data])
  const wall = data ? naiveWall(now.toISOString(), data.timezone) : ''
  const stats = useMemo(() => new Map((data?.people ?? []).map(p => {
    const mine = shifts.filter(s => s.staff_member_id === p.id), hours = weekHours(p.id, week, [...shifts, ...near])
    return [p.id, { hours, count: mine.length, bad: breaches.filter(b => b.staff_member_id === p.id).length }] as const
  })), [data, shifts, near, week, breaches])
  const people = useMemo(() => {
    const shown = wide ? days : [day], first = (p: LinePerson) => shifts.filter(s => s.staff_member_id === p.id && shown.includes(s.start_time.slice(0, 10))).map(s => s.start_time).sort()[0] ?? '9999'
    const owed = (p: LinePerson) => (isUnder(stats.get(p.id)?.hours ?? 0, p.wants) ? (stats.get(p.id)?.hours ?? 0) - (p.wants?.min ?? 0) : 1)
    return [...(data?.people ?? [])].sort((a, b) => (pref.group ? a.job.localeCompare(b.job) : 0) || (pref.sort === 'on' ? first(a).localeCompare(first(b)) : pref.sort === 'short' ? owed(a) - owed(b) : 0) || a.name.localeCompare(b.name))
  }, [data, shifts, wide, days, day, pref, stats])
  const cells = useMemo(() => new Map(days.map(d => { const n = data?.needs.find(x => x.date === d), c = hourCells(d, r.from, r.to, shifts, n); return [d, { n, c, short: shortStretches(c) }] as const })), [days, data, shifts, r])

  // ── Changing a shift ──
  const change = useCallback((s: ShiftEntry, said?: string) => onChange(shifts.map(x => (x.id === s.id ? s : x)), said), [shifts, onChange])
  const priced = async (was: ShiftEntry, s: ShiftEntry) => { if (!data?.pay) return s; const c = await priceOf(was, s); return { ...s, cost_cents: c?.now ?? 0 } }
  const drop = async (was: ShiftEntry, s: ShiftEntry) => {
    const p = data?.people.find(x => x.id === s.staff_member_id), why = p && data ? landing(s, shifts, data.check, p) : []
    if (why.length) { setAsk({ was, now: s, why }); return }
    change(await priced(was, s), `${p?.first ?? 'That shift'}: ${dayShort(s.start_time.slice(0, 10))}, ${timesOf(s)}. Not saved yet.`)
  }

  // ── Dragging (820px and wider): a mouse or pen picks a bar up at once; a finger holds for a moment, so scrolling still works. ──
  const swipeRef = useRef({ x: 0, y: 0 }), swipe = swipeRef.current, box = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null), hold = useRef<Held | null>(null), used = useRef(false), px = pref.close ? 40 : 24, dayW = (r.to - r.from) * px
  const grab = (s: ShiftEntry, grip: boolean) => (e: RPointer<HTMLElement>) => {
    if (e.button !== 0 || !data) return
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
        const di = Math.max(0, Math.min(days.length - 1, Math.floor((last.x - t.left) / dayW))), left = days.indexOf(sd) * dayW + ((a - r.from * 60) / 60) * px + dx
        const m = Math.max(0, Math.min(1425, snap(r.from * 60 + ((left - di * dayW) / px) * 60))), el = document.elementsFromPoint(last.x, last.y).map(x => (x as HTMLElement).closest?.('[data-person]')).find(Boolean) as HTMLElement | undefined
        const p = data.people.find(x => x.id === el?.dataset.person)
        next = { ...retime(s, at(days[di], m), at(days[di], m + b - a)), ...(p && p.id !== s.staff_member_id ? { staff_member_id: p.id, staff_name: p.name, staff_color: p.color || '#7FB897', confirmed_by_staff: false } : {}) }
      }
      if (next.start_time === h.next.start_time && next.end_time === h.next.end_time && next.staff_member_id === h.next.staff_member_id) return
      hold.current = { ...h, next, moved: true }; used.current = true; setHeld(hold.current)
    }
    const edge = () => { const bx = box.current?.getBoundingClientRect(); if (live && bx && hold.current?.moved) { const d = last.x > bx.right - 44 ? 12 : last.x < bx.left + 244 && last.x > bx.left ? -12 : 0; if (d && box.current) { box.current.scrollLeft += d; read() } } raf = requestAnimationFrame(edge) }
    const mv = (ev: PointerEvent) => { if (ev.pointerId !== id) return; last = { x: ev.clientX, y: ev.clientY }; if (!live) { if (Math.hypot(last.x - x0, last.y - y0) > 8) end(); return } if (hold.current?.moved || Math.hypot(last.x - x0, last.y - y0) > 5) read() }
    const stop = (ev: TouchEvent) => { if (live && touch) ev.preventDefault() }
    const end = () => { clearTimeout(timer); cancelAnimationFrame(raf); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', no); window.removeEventListener('touchmove', stop); window.removeEventListener('keydown', esc); hold.current = null; setHeld(null) }
    const up = (ev: PointerEvent) => { if (ev.pointerId !== id) return; const h = hold.current; end(); if (h?.moved && (h.next.start_time !== s.start_time || h.next.end_time !== s.end_time || h.next.staff_member_id !== s.staff_member_id)) void drop(s, h.next) }
    const no = () => end(), esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') end() }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', no); window.addEventListener('touchmove', stop, { passive: false }); window.addEventListener('keydown', esc); raf = requestAnimationFrame(edge)
  }
  const heldWas = held ? shifts.find(s => s.id === held.id) : undefined, heldKey = held?.moved ? JSON.stringify([held.next.start_time, held.next.end_time, held.next.staff_member_id]) : ''
  useEffect(() => {
    if (!heldKey || !data?.pay || !heldWas || !held) return
    let on = true; setCost('…'); const t = setTimeout(() => void priceOf(heldWas, held.next).then(c => { if (on) setCost(c ? costWords(c.was, c.now) : '') }), 250)
    return () => { on = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- priced when it lands on a new time or person
  }, [heldKey])
  const ready = !!data
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once a week and size, never while someone is scrolling
  useLayoutEffect(() => { if (wide && data && box.current) { const i = days.indexOf(today), m = i >= 0 ? minuteOf(today, wall) : 0; box.current.scrollLeft = i < 0 ? 0 : i * dayW + Math.max(0, (Math.min(m, r.to * 60) - r.from * 60) / 60 - 2) * px } }, [wide, week, ready, pref.close])

  if (failed) return <p role="alert" style={{ fontSize: 15, color: L.text, background: L.bg, padding: 16, borderRadius: 14 }}>Day line could not be loaded. Your roster is safe; reload the page, or use the grid.</p>
  if (!data) return <div aria-busy="true" aria-label="Loading Day line" style={{ height: 260, borderRadius: 14, background: L.bg }} />

  const open = data.open.filter(o => wide || o.start.slice(0, 10) === day), openShift = sheet?.k === 'open' ? data.open.find(o => o.id === sheet.id) : null, sheetShift = sheet?.k === 'shift' ? shifts.find(s => s.id === sheet.id) : null, sheetPerson = sheet?.k === 'person' ? data.people.find(p => p.id === sheet.id) : null
  const tapShift = (s: ShiftEntry) => { if (used.current) { used.current = false; return } setSheet({ k: 'shift', id: s.id }) }
  const badIds = new Set(breaches.map(b => b.shift_id).filter(Boolean)), rowH = 52

  /** One person's (or the open row's) stretch of one day. */
  const lane = (d: string, p: LinePerson) => {
    const away = data.away.filter(a => a.staff_id === p.id && d >= a.from && d <= a.to).sort((a, b) => Number(a.asked) - Number(b.asked))[0], cant = cantWork(data.check.unavailable, p.id, d)
    const mine = shifts.filter(s => s.staff_member_id === p.id && s.start_time.slice(0, 10) === d), other = near.filter(s => s.staff_member_id === p.id && s.start_time.slice(0, 10) === d), ghost = held?.moved && held.next.staff_member_id === p.id && held.next.start_time.slice(0, 10) === d ? held.next : null
    const inPx = (m: number) => (m / 60) * (wide ? px : 330 / (r.to - r.from))
    return <div key={'day' + d} data-day={d} onClick={() => { if (!used.current) onAdd(p.id, d); used.current = false }} title={wide ? `Add a shift for ${p.first} on ${dayName(d)}` : undefined} style={{ position: 'relative', height: rowH, width: wide ? dayW : '100%', flexShrink: 0, cursor: 'pointer', borderLeft: wide ? '2px solid ' + L.line : undefined, boxSizing: 'border-box', ...lines(r) }}>
      {cant.map((c, i) => <span key={i} role="img" aria-label={`Can't work ${c.from === 0 && c.to === 1440 ? 'this day' : `${clock(c.from)} to ${clock(c.to)}`}`} style={{ position: 'absolute', top: 0, bottom: 0, ...place(c.from, c.to, r), background: hatch, pointerEvents: 'none' }}>{!mine.length && !away && inPx(Math.min(c.to, r.to * 60) - Math.max(c.from, r.from * 60)) > 84 && <span style={{ position: 'absolute', left: 6, bottom: 4, fontSize: 14, color: L.text, background: L.bg, borderRadius: 6, padding: '0 6px' }}>Can&apos;t work</span>}</span>)}
      {away && <span style={{ position: 'absolute', inset: '4px 0', borderRadius: 9, background: away.asked ? 'transparent' : 'rgba(217,130,43,.20)', border: `1.5px ${away.asked ? 'dashed' : 'solid'} ${L.amber}`, color: L.text, fontSize: 14, fontWeight: 600, display: 'flex', alignItems: mine.length ? 'flex-end' : 'center', paddingLeft: 8, pointerEvents: 'none' }}>{away.asked ? 'Asked for leave' : away.word}</span>}
      {other.map(s => <span key={s.id} title={`Already on elsewhere, ${timesOf(s)}`} style={{ position: 'absolute', top: 8, bottom: 8, ...place(minuteOf(d, s.start_time), minuteOf(d, s.end_time), r), borderRadius: 8, border: '1.5px dashed ' + L.muted, color: L.text, background: L.up, fontSize: 14, display: 'flex', alignItems: 'center', paddingLeft: 6, overflow: 'hidden', whiteSpace: 'nowrap', pointerEvents: 'none' }}>Elsewhere</span>)}
      {mine.map(s => <Bar key={s.id} s={s} day={d} r={r} bad={badIds.has(s.id)} words={inPx(minuteOf(d, s.end_time) - minuteOf(d, s.start_time)) > 96} ghost={!!held?.moved && held.id === s.id} onTap={() => tapShift(s)} {...(wide ? { onDown: grab(s, false), onGrip: grab(s, true) } : {})} />)}
      {ghost && <Bar s={ghost} day={d} r={r} bad={false} words held />}
      {d === wall.slice(0, 10) && minuteOf(d, wall) > r.from * 60 && minuteOf(d, wall) < r.to * 60 && <span aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, left: place(minuteOf(d, wall), minuteOf(d, wall), r).left, borderLeft: '2px solid #E5533D', zIndex: 3, pointerEvents: 'none' }} />}
    </div>
  }
  const openLane = (d: string) => <div key={'open' + d} style={{ position: 'relative', height: rowH, width: wide ? dayW : '100%', flexShrink: 0, borderLeft: wide ? '2px solid ' + L.line : undefined, boxSizing: 'border-box', ...lines(r) }}>
    {data.open.filter(o => o.start.slice(0, 10) === d).map((o, i, all) => <button key={o.id} type="button" onClick={() => setSheet({ k: 'open', id: o.id })} aria-label={`Open shift, ${dayName(d)}, ${timesOf({ start_time: o.start, end_time: o.end })}${o.asked ? `, ${o.asked} asked for it` : ''}`} style={{ ...plain, position: 'absolute', top: all.length > 1 ? 2 + i * 6 : 4, height: 44, ...place(minuteOf(d, o.start), minuteOf(d, o.end), r), background: '#7A4A12', color: '#fff', borderRadius: 9, fontSize: 14, fontWeight: 600, padding: '0 6px', overflow: 'hidden', whiteSpace: 'nowrap', border: '1px dashed #F0B36A' }}>{wide ? timesOf({ start_time: o.start, end_time: o.end }) + (o.asked ? `, ${o.asked} asked` : '') : 'Open'}</button>)}
  </div>
  const strip = (d: string) => { const x = cells.get(d)!, w = 100 / Math.max(1, x.c.length); return <div key={'strip' + d} style={{ width: wide ? dayW : '100%', flexShrink: 0, borderLeft: wide ? '2px solid ' + L.line : undefined, boxSizing: 'border-box', fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
    {(['on', 'need'] as const).map(k => <div key={k} style={{ display: 'flex', height: 24, lineHeight: '24px' }} aria-hidden>{x.c.map(c => <span key={c.hour} style={{ width: `${w}%`, textAlign: 'center', fontWeight: k === 'on' ? 700 : 400, color: k === 'on' && c.short ? '#fff' : k === 'need' ? L.muted : L.text, background: k === 'on' && c.short ? '#A3420F' : undefined }}>{k === 'on' ? c.on : c.need === null ? '?' : c.need || ''}</span>)}</div>)}
  </div> }
  const shorts = (d: string): ReactNode => { const x = cells.get(d)!, n = x.n; return <div key={'short' + d} style={{ width: wide ? dayW : '100%', flexShrink: 0, boxSizing: 'border-box', padding: wide ? '4px 8px 8px' : '8px 0 0', borderLeft: wide ? '2px solid ' + L.line : undefined, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'flex-start' }}>
    {x.short.map(s => <button key={s.from} type="button" onClick={() => setSheet({ k: 'short', date: d, s })} style={{ ...btn(), minHeight: 44, borderColor: '#D9822B', borderWidth: 2, background: L.bg, color: L.text }}>{s.words}</button>)}
    {!x.short.length && <span style={{ fontSize: 14, color: L.muted, padding: '6px 0', lineHeight: 1.45 }}>{n?.hours ? 'Enough people every hour.' : n?.closed ?? 'What this day needed is not known.'}</span>}
  </div> }
  const nameCell = (p: LinePerson) => { const st = stats.get(p.id)!, bits = [pref.job ? p.job : '', pref.count ? `${st.count}${p.wants?.shifts ? ` of about ${p.wants.shifts}` : ''} ${st.count === 1 && !p.wants?.shifts ? 'shift' : 'shifts'}` : ''].filter(Boolean)
    return <button type="button" onClick={() => setSheet({ k: 'person', id: p.id })} aria-label={`${p.name}, ${hoursAgainst(st.hours, p.wants)}${st.bad ? `, ${st.bad} to fix` : ''}`} style={{ ...plain, display: 'block', width: '100%', minHeight: 44, fontSize: 14, lineHeight: 1.35 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 15, fontWeight: 700 }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>{st.bad > 0 && <span style={{ background: L.amber, color: '#1b1207', borderRadius: 99, padding: '0 7px', fontSize: 14, flexShrink: 0 }}>{st.bad} to fix</span>}</span>
      <span style={{ color: L.muted, display: 'block', ...(wide ? { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } : {}) }}>{[pref.hours ? hoursAgainst(st.hours, p.wants) + (isOver(st.hours, p.wants) ? ' (over)' : '') : '', ...bits].filter(Boolean).join(', ')}</span>
    </button> }
  const heading = (p: LinePerson, i: number) => (pref.group && (i === 0 || people[i - 1].job !== p.job) ? p.job : null)
  const why = [...new Set(data.needs.map(n => n.why).filter(Boolean))], shortDays = days.filter(d => cells.get(d)!.short.length)
  const turn = (n: number) => { const i = days.indexOf(day) + n; if (days[i]) setDay(days[i]) }
  const stick = { position: 'sticky', left: 0, zIndex: 8, width: 210, flexShrink: 0, background: L.bg, padding: '4px 10px 4px 0', boxSizing: 'border-box', borderRight: '1px solid ' + L.line } as const

  return (
    <section aria-label="Day line" style={{ background: L.bg, color: L.text, borderRadius: 14, border: '1px solid ' + L.line, padding: wide ? 14 : 12, fontSize: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>{shortDays.length ? <><b>Short on {shortDays.map(d => dayName(d)).join(', ').replace(/, ([^,]*)$/, ' and $1')}.</b> Tap a short stretch to see who is free.</> : data.needs.some(n => n.hours) ? <b>Every open hour has enough people.</b> : 'What each hour needs is not known for this week.'}</p>
        <button type="button" style={btn()} onClick={() => setSheet({ k: 'view' })}>What to show</button>
      </div>

      {!wide ? <>
        <div role="tablist" aria-label="Day" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 10 }}>{days.map(d => { const sh = cells.get(d)!.short.length > 0; return <button key={d} type="button" role="tab" aria-selected={d === day} aria-label={`${dayShort(d)}${sh ? ', short of people' : ''}`} onClick={() => setDay(d)} style={{ ...plain, textAlign: 'center', minHeight: 52, borderRadius: 10, fontSize: 14, lineHeight: 1.3, background: d === day ? '#2D5240' : L.up, color: d === day ? '#fff' : L.text, fontWeight: d === day ? 700 : 500, border: `2px solid ${sh ? L.amber : 'transparent'}` }}>{dayName(d).slice(0, 3)}<br />{Number(d.slice(8, 10))}</button> })}</div>
        <div onTouchStart={e => { swipe.x = e.touches[0].clientX; swipe.y = e.touches[0].clientY }} onTouchEnd={e => { const dx = e.changedTouches[0].clientX - swipe.x, dy = e.changedTouches[0].clientY - swipe.y; if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) turn(dx < 0 ? 1 : -1) }} style={{ touchAction: 'pan-y' }}>
          <h2 style={{ fontSize: 17, margin: '0 0 4px' }}>{dayName(day)}{day === today ? ', today' : ''}</h2>
          <HourMarks r={r} every={Math.max(2, Math.ceil((r.to - r.from) / 5))} />
          {open.length > 0 && <div style={{ background: 'rgba(217,130,43,.14)', borderRadius: 10, padding: '6px 0 2px', marginBottom: 8 }}><b style={{ fontSize: 15, padding: '0 8px' }}>{open.length} open {open.length === 1 ? 'shift' : 'shifts'}: {open.map(o => timesOf({ start_time: o.start, end_time: o.end }) + (o.asked ? ` (${o.asked} asked)` : '')).join(', ')}</b>{openLane(day)}</div>}
          {people.map((p, i) => { const on = shifts.filter(s => s.staff_member_id === p.id && s.start_time.slice(0, 10) === day); return <div key={p.id} data-person={p.id} style={{ borderTop: '1px solid ' + L.line, padding: '6px 0 8px' }}>
            {heading(p, i) && <h3 style={{ fontSize: 15, margin: '4px 0 6px' }}>{heading(p, i)}</h3>}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><div style={{ flex: 1, minWidth: 0 }}>{nameCell(p)}</div>{on.length > 0 && <span style={{ fontSize: 14, fontWeight: 600, textAlign: 'right', flexShrink: 0, maxWidth: '48%' }}>{on.map(s => timesOf(s)).join(', ')}</span>}</div>
            {lane(day, p)}
          </div> })}
          {!people.length && <p style={{ fontSize: 15 }}>Nobody is on your team yet. <a href="/dashboard/staff" style={{ color: 'inherit' }}>Add your staff first.</a></p>}
          <div style={{ borderTop: '2px solid ' + L.line, paddingTop: 8 }}><span style={{ fontSize: 14, color: L.muted }}>People on each hour, then how many it needs</span>{strip(day)}<HourMarks r={r} every={Math.max(2, Math.ceil((r.to - r.from) / 5))} />{shorts(day)}</div>
        </div>
      </> : <div ref={box} data-line-box tabIndex={0} aria-label="The week, hour by hour. Scroll sideways." style={{ overflow: 'auto', maxHeight: '78vh', position: 'relative', overscrollBehaviorX: 'contain' }}>
        <div style={{ width: 210 + dayW * 7 }}>
          <div style={{ display: 'flex', position: 'sticky', top: 0, zIndex: 10, background: L.bg, borderBottom: '1px solid ' + L.line }}>
            <div style={{ ...stick, zIndex: 11, color: L.muted, display: 'flex', alignItems: 'flex-end' }}>{people.length} people</div>
            <div ref={track} style={{ display: 'flex' }}>{days.map(d => <div key={d} style={{ width: dayW, flexShrink: 0, borderLeft: '2px solid ' + L.line, boxSizing: 'border-box' }}><b style={{ position: 'sticky', left: 218, display: 'inline-block', padding: '4px 8px 0', fontSize: 15 }}>{dayShort(d)}{d === today ? ', today' : ''}</b><HourMarks r={r} every={pref.close ? 2 : 3} /></div>)}</div>
          </div>
          {data.open.length > 0 && <div style={{ display: 'flex', position: 'sticky', top: 52, zIndex: 9, background: L.bg }}><div style={{ ...stick, zIndex: 10, fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', boxShadow: 'inset 4px 0 0 ' + L.amber, paddingLeft: 12 }}>{data.open.length} open {data.open.length === 1 ? 'shift' : 'shifts'}</div><div style={{ display: 'flex', background: 'rgba(217,130,43,.14)' }}>{days.map(openLane)}</div></div>}
          {people.map((p, i) => <div key={p.id}>
            {heading(p, i) && <div style={{ background: L.up }}><b style={{ position: 'sticky', left: 0, display: 'inline-block', padding: '6px 10px', fontSize: 15 }}>{heading(p, i)}</b></div>}
            <div data-person={p.id} style={{ display: 'flex', borderBottom: '1px solid ' + L.line, background: held?.moved && held.next.staff_member_id === p.id ? 'rgba(127,184,151,.12)' : undefined }}><div style={stick}>{nameCell(p)}</div>{days.map(d => lane(d, p))}</div>
          </div>)}
          <div style={{ position: 'sticky', bottom: 0, zIndex: 9, background: L.bg, borderTop: '2px solid ' + L.line }}>
            <div style={{ display: 'flex' }}><div style={{ ...stick, zIndex: 10, lineHeight: '24px', padding: 0 }}>People on<br /><span style={{ color: L.muted }}>Needed</span></div>{days.map(strip)}</div>
            <div style={{ display: 'flex' }}><div style={{ ...stick, zIndex: 10 }} />{days.map(shorts)}</div>
          </div>
        </div>
      </div>}
      {why.length > 0 && <p style={{ fontSize: 14, color: L.muted, lineHeight: 1.5, margin: '10px 0 0' }}>How many are needed comes from {why.join('; ')}. <a href="/dashboard/staff/rules" style={{ color: L.text, display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>Change your cover rules</a></p>}

      {held?.moved && heldWas && (() => { const p = data.people.find(x => x.id === held.next.staff_member_id), w = p ? landing(held.next, shifts, data.check, p) : []; return <div role="status" style={{ position: 'fixed', left: '50%', bottom: 20, transform: 'translateX(-50%)', zIndex: 1100, background: '#16211b', color: '#E8EDE7', border: `2px solid ${w.length ? L.amber : '#7FB897'}`, borderRadius: 14, padding: '10px 16px', fontSize: 15, lineHeight: 1.45, maxWidth: 'min(560px, 92vw)', pointerEvents: 'none' }}><b>{p?.first}, {dayShort(held.next.start_time.slice(0, 10))}, {timesOf(held.next)}</b>{cost ? `. ${cost[0].toUpperCase()}${cost.slice(1)}` : ''}<br />{w.length ? w.join(' ') : `${paidHours(held.next)} hours. Nothing in the way.`}</div> })()}
      {ask && <OwnerSheet title="Put it there?" onClose={() => setAsk(null)}>
        <p style={{ fontSize: 15.5 }}>{ask.now.staff_name}, {dayShort(ask.now.start_time.slice(0, 10))}, {timesOf(ask.now)}.</p>{ask.why.map(w => <p key={w} style={{ fontSize: 15, borderLeft: '3px solid ' + L.amber, paddingLeft: 10 }}>{w}</p>)}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}><button type="button" style={{ ...btn(true), flex: 1, minHeight: 48 }} onClick={() => setAsk(null)}>Put it back</button><button type="button" style={{ ...btn(), flex: 1, minHeight: 48 }} onClick={() => { const a = ask; setAsk(null); void priced(a.was, a.now).then(s => change(s, 'Moved. Not saved yet.')) }}>Put it there anyway</button></div>
      </OwnerSheet>}
      {sheetShift && <ShiftSheet key={sheetShift.id} shift={sheetShift} start={sheet?.k === 'shift' && sheet.give ? 'give' : undefined} data={data} shifts={shifts} breaches={breaches} week={days} site={site} onClose={() => setSheet(null)} onKeep={s => { setSheet(null); if (!wide) setDay(s.start_time.slice(0, 10)); change(s, 'Changed on your draft. Not saved yet.') }} onOff={() => { setSheet(null); onChange(shifts.filter(x => x.id !== sheetShift.id), 'Taken off your draft. Not saved yet.') }} onMore={() => { setSheet(null); onEdit(sheetShift) }} />}
      {sheetPerson && <PersonSheet key={sheetPerson.id + JSON.stringify(sheetPerson.wants)} p={sheetPerson} hours={stats.get(sheetPerson.id)!.hours} count={stats.get(sheetPerson.id)!.count} data={data} shifts={shifts} breaches={breaches} onClose={() => setSheet(null)} onShift={(s, give) => setSheet({ k: 'shift', id: s.id, give })} onAdd={() => { setSheet(null); onAdd(sheetPerson.id, wide ? (days.includes(today) ? today : days[0]) : day) }} onFix={(s, said) => { const was = shifts.find(x => x.id === s.id)!; void priced(was, s).then(x => change(x, said + ' Not saved yet.')) }} onWants={() => onReload('wants')} />}
      {sheet?.k === 'short' && <ShortSheet date={sheet.date} s={sheet.s} role={data.needs.find(n => n.date === sheet.date)?.hours?.find(h => h.hour * 60 === sheet.s.from)?.role ?? null} data={data} shifts={shifts} site={site} onClose={() => setSheet(null)} onAdd={(id, start, end, brk, role, cents) => {
        const p = data.people.find(x => x.id === id)!, s: ShiftEntry = { id: crypto.randomUUID(), staff_member_id: id, staff_name: p.name, staff_color: p.color || '#7FB897', outlet_id: site, area_id: null, area_name: null, role: role ?? (p.job === 'No job set' ? null : p.job), start_time: start, end_time: end, break_minutes: brk, hours: 0, cost_cents: cents ?? 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' }
        setSheet(null); onChange([...shifts, { ...s, hours: paidHours(s) }], `${p.first} is on your draft, ${timesOf(s)}${cents !== null ? `, ${usd(cents)}` : ''}. Not saved yet.`)
      }} />}
      {openShift && (data.owner && !dirty ? <CoverSheet id={openShift.id} venue={venue} onClose={() => setSheet(null)} onChanged={async () => onReload('roster')} /> : <OwnerSheet title={`Open shift, ${dayShort(openShift.start.slice(0, 10))}`} onClose={() => setSheet(null)}><p style={{ fontSize: 15.5, lineHeight: 1.5 }}>{timesOf({ start_time: openShift.start, end_time: openShift.end })}{openShift.role ? `, ${openShift.role}` : ''}. {openShift.asked ? `${openShift.asked} asked for it.` : 'Nobody has asked for it yet.'}</p><p style={{ fontSize: 15, lineHeight: 1.5, color: L.muted }}>{data.owner ? 'You have changes that are not saved. Save the draft first, then fill this one, so neither is lost.' : 'The owner decides who gets an open shift.'}</p></OwnerSheet>)}
      {sheet?.k === 'view' && <OwnerSheet title="What to show" onClose={() => setSheet(null)}>
        {([['group', 'Group people by job'], ['job', 'Their job'], ['hours', 'Hours, and hours they want'], ['count', 'How many shifts'], ...(wide ? [['close', 'Close up (wider hours)']] : [])] as Array<[keyof Prefs, string]>).map(([k, t]) => <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, fontSize: 15.5 }}><input type="checkbox" checked={!!pref[k]} onChange={e => choose({ [k]: e.target.checked })} style={{ width: 24, height: 24, accentColor: '#2D5240' }} />{t}</label>)}
        <label style={{ display: 'block', fontSize: 15, marginTop: 8 }}>Order<select value={pref.sort} onChange={e => choose({ sort: e.target.value as Prefs['sort'] })} style={{ width: '100%', minHeight: 48, marginTop: 4, fontSize: 16, borderRadius: 10, background: L.up, color: L.text, border: '1px solid ' + L.line, padding: '0 10px' }}><option value="on">Who starts first</option><option value="name">Name</option><option value="short">Furthest under the hours they want</option></select></label>
      </OwnerSheet>}
    </section>
  )
}
