'use client'
/**
 * TEAM-7 — the week by person, as a manager of 35 needs it: one slim row each, the name and its columns held still on the left, the day row held
 * still on top, and a cell for every day. A cell says what the day is before any shift is on it and holds the shifts as solid chips. Shifts are
 * moved by dragging them, copied with Ctrl or Alt held, and placed from the usual shifts on the right. While something is in the hand every row
 * says whether that person can take it, and nothing is drawn again: only the moving chip and the words change. It reports; the schedule decides.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as RMouse, type PointerEvent as RPointer, type ReactNode } from 'react'
import { at, dayName, dayShort, freeCheck, minuteOf, timesOf } from '@/lib/staff/dayline'
import type { DayLineData } from '@/lib/staff/dayline-load'
import { fitFor } from '@/lib/staff/fit-words'
import { holdPress, ownPress } from '@/lib/staff/hold'
import type { ShiftEntry } from '@/lib/staff/roster'
import { intoSight, cellState, chipTimes, chipWords, daysBetween, openFit, GRID, holidayOf, initials, RULE_WORD, wordWidth, type CellState } from '@/lib/staff/schedule-grid'
import { hatchOf, LOOKS, stripeOf, type Colours, type Look } from '@/lib/staff/schedule-look'
import { COLS, inArea, peopleWords, type Col, type Row, type SortBy, type View } from '@/lib/staff/schedule-rows'
import { heldFast } from '@/lib/staff/shift-edits'
import { areasOf } from '@/lib/staff/shift-parts'
import type { Usual } from '@/lib/staff/shift-line'
import { LockMark } from './dayline-bits'
import { bare, ColCell, hide } from './grid-bits'
import type { RuleBreach } from './RosterRuleCheck'

export const leftWidth = (cols: Col[]) => GRID.name + cols.reduce((t, c) => t + COLS[c].slim, 0)
export type MenuFor = { k: 'shift'; id: string } | { k: 'empty'; staff: string; day: string; area: string | null } | { k: 'person'; id: string }
export interface Spot2 { x: number; y: number }
/** What the hand is holding between clicks: copies of a shift, or a usual shift. */
export interface Brush { label: string; usual: string | null; start: string; end: string; brk: number }
const NONE: RuleBreach[] = [], EMPTY: ShiftEntry[] = []

/** The small phone on a chip: one click to who can come. */
export const PhoneMark = () => <svg aria-hidden width="11" height="11" viewBox="0 0 16 16" fill="currentColor"><path d="M3.2 1.5 5.6 1l1.7 3.6-1.6 1.5c.8 1.7 2.1 3 3.8 3.9l1.5-1.6L14.6 10l-.5 2.5c-.2.9-.9 1.5-1.8 1.4C6.900 13.300 2.700 9.100 2.100 3.500 2 2.500 2.400 1.700 3.200 1.500Z" /></svg>

/** One shift. Solid, white words, the time in bold; never told apart by colour alone: every state has a word or a mark with words behind it. */
const Chip = memo(function Chip({ also, s, k, width, tall, stripe, bad, lit, extra, onTap, onCover }: { /** The same shift, already drawn in the band of the area it starts in. */ also?: boolean; s: ShiftEntry; k: Colours; width: number; tall: boolean; stripe: string | null; bad: RuleBreach[]; lit: boolean; extra: string | null; onTap: (id: string) => void; onCover: ((id: string) => void) | null }) {
  const day = s.start_time.slice(0, 10), a = minuteOf(day, s.start_time), z = minuteOf(day, s.end_time), brk = Number(s.break_minutes) || 0, gone = !!s.absent, no = !!s.declined_at
  const time0 = chipTimes(s)[1], word = bad.length ? (RULE_WORD[bad[0].kind] ?? 'Check') + (bad.length > 1 ? ` +${bad.length - 1}` : '') : '', inner = width - (stripe ? 13 : 11), base = s.locked ? 16 : 0, roomFor = (extra_: number) => wordWidth(time0) + base + extra_ + wordWidth(word, 10.5) + 20 <= inner, yes = s.confirmed_by_staff && !gone && !no && (!bad.length || roomFor(11) || !roomFor(0)), fixed = base + (yes ? 11 : 0)
  const said = bad.length > 0 && roomFor(yes ? 11 : 0), mark = bad.length ? (said ? wordWidth(word, 10.5) + 18 : bad.length > 1 ? 24 : 18) : 0
  const w = tall || width > 130 ? chipWords(s, inner - fixed - mark, tall ? null : extra) : { time: time0, extra: null as string | null }, brkAt = brk > 0 ? (s.break_at ? minuteOf(day, `${day}T${s.break_at}`) + (minuteOf(day, `${day}T${s.break_at}`) < a ? 1440 : 0) : a + (z - a - brk) / 2) : null
  const label = `${s.staff_name}, ${dayShort(day)}, ${timesOf(s)}${extra ? ', ' + extra : ''}${brk ? `, ${brk} minute break` : ''}${s.locked ? ', locked' : ''}${gone ? ', absent' : no ? ', said they can’t' : s.confirmed_by_staff ? ', confirmed' : ''}`
  return <div className="wg-chip" data-testid={also ? 'shift-chip-also' : 'shift-chip'} data-shift={s.id} data-shift-id={s.id} data-staff-id={s.staff_member_id} data-day={day} data-start={s.start_time.slice(11, 16)} data-end={s.end_time.slice(11, 16)} data-locked={s.locked ? 'true' : undefined} data-alerts={bad.length} title={(also ? 'The same shift, which moves to this area. ' : '') + label + (bad.length ? '\n' + bad.map(b => b.text).join('\n') : '')}
    style={{ position: 'relative', flex: '1 1 0', minWidth: 0, height: '100%', boxSizing: 'border-box', borderRadius: 5, overflow: 'hidden', background: gone ? k.paper : k.shift, color: gone ? k.text : '#fff', border: gone ? `1.5px dashed ${k.warn}` : bad.length || no ? `2px solid ${k.stripes[0]}` : `1px solid ${k.edge}`, boxShadow: lit ? `0 0 0 2px ${k.paper}, 0 0 0 4px ${k.ring}` : undefined, opacity: also ? .72 : 1, zIndex: lit ? 3 : 1, touchAction: 'pan-x pan-y', cursor: heldFast(s) ? 'pointer' : 'grab' }}>
    <button type="button" className="m-tap-ok wg-main" aria-label={label + (bad.length ? `. ${bad.length} to fix` : '')} onClick={() => onTap(s.id)}
      style={{ ...bare, cursor: 'inherit', width: '100%', height: '100%', display: 'flex', flexDirection: tall ? 'column' : 'row', alignItems: tall ? 'flex-start' : 'center', justifyContent: tall ? 'center' : 'flex-start', gap: tall ? 0 : 5, padding: `0 3px 0 ${stripe ? 7 : 5}px`, boxSizing: 'border-box', fontSize: 12, lineHeight: tall ? 1.25 : 1, whiteSpace: 'nowrap' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 3, minWidth: 0, maxWidth: '100%' }}>
        {s.locked && <LockMark />}<b style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{gone ? 'Absent' : no ? 'Can’t' : w.time}</b>{yes && <span aria-hidden>✓</span>}
        {bad.length > 0 && <span aria-hidden style={{ flexShrink: 0, background: k.stripes[0], color: '#1C2620', borderRadius: 7, padding: '1px 4px', fontSize: 10.5, fontWeight: 700, lineHeight: 1.1 }}>! {said ? word : bad.length > 1 ? bad.length : ''}</span>}
        {!tall && w.extra && <span style={{ fontWeight: 400, opacity: .92, overflow: 'hidden', textOverflow: 'ellipsis' }}>{w.extra}</span>}{!tall && extra && !w.extra && <span style={hide}> {extra}</span>}{s.locked && !tall && <span style={hide}> Locked</span>}
      </span>
      {tall && <span style={{ fontWeight: 400, fontSize: 11.5, opacity: .92, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>{extra}{s.locked ? ' · Locked' : ''}</span>}
    </button>
    {stripe && <span aria-hidden style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: stripe, pointerEvents: 'none' }} />}
    {/* The break is a notch in the foot of the chip, where in the shift it falls. */}
    {brkAt !== null && !gone && z > a && <span aria-hidden style={{ position: 'absolute', bottom: 0, height: 3, left: `${Math.max(4, Math.min(92, ((brkAt - a) / (z - a)) * 100))}%`, width: Math.max(4, Math.min(14, (brk / (z - a)) * width)), background: k.paper, borderRadius: '2px 2px 0 0', pointerEvents: 'none' }} />}
    {!also && bad.map((b, i) => <span key={i} data-testid="shift-alert" data-shift-id={s.id} data-rule={b.kind} style={hide}>{b.text}</span>)}
    {onCover && <button type="button" data-testid="shift-cover-button" className="wg-cover m-tap-ok" aria-label={`Who can come instead: ${label}`} title="Who can come instead" onClick={e => { e.stopPropagation(); onCover(s.id) }} style={{ ...bare, position: 'absolute', right: 0, top: 0, bottom: 0, width: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff', color: '#2D5240' }}><PhoneMark /></button>}
  </div>
})

interface RowIn { x: Row; k: Colours; /** They have told the shop when they can't work, so a clear day is a day they can. */ said: boolean; days: string[]; cols: Col[]; left: number; h: number; dayW: number; mine: ShiftEntry[]; near: string; states: CellState[]; bad: RuleBreach[]; areaIds: string[]; /** The shift on the panel, when it is on this row. */ editing: string | null; ticked: boolean; focus: boolean; today: string; hatch: string; act: Acts }
interface Acts { tap: (id: string) => void; cover: ((id: string) => void) | null; empty: (staffId: string, day: string, at: Spot2, area: string | null) => void; person: (id: string) => void; tick: (id: string) => void; peek: (id: string | null, at?: Spot2) => void }
const rowKey = (x: Row) => [x.key, x.area, x.hours, x.diff, x.bad, x.count, Object.values(x.cells).join('|')].join('~')
/** A row is drawn again only when something on it changed. An edit to one shift draws one row, not 35. */
const sameRow = (a: RowIn, b: RowIn) => (Object.keys(a) as Array<keyof RowIn>).every(f => (f === 'x' ? a.x.p === b.x.p && rowKey(a.x) === rowKey(b.x) : a[f] === b[f]))
const PersonRow = memo(function PersonRow({ x, k, said, days, cols, left, h, dayW, mine, near, states, bad, areaIds, editing, ticked, focus, today, hatch, act }: RowIn) {
  const p = x.p, tall = h >= GRID.roomy
  return <div data-person={p.id} data-testid="roster-person-row" data-staff-id={p.id} data-focus={focus ? 'true' : undefined} data-area={x.area ?? undefined} className="wg-row" style={{ display: 'flex', height: h, borderBottom: '1px solid ' + k.line, boxSizing: 'border-box', ...(focus ? { position: 'relative' } : {}) }}>
    <div style={{ position: 'sticky', left: 0, zIndex: 4, width: left, flexShrink: 0, display: 'flex', alignItems: 'center', background: ticked || focus ? k.free : k.paper, borderRight: '1px solid ' + k.line, boxSizing: 'border-box' }}>
      {/* The circle is the tick: initials, or how many things to fix. Pressed, this person is one of the many. */}
      <button type="button" data-testid="roster-select" data-staff-id={p.id} aria-pressed={ticked} aria-label={`Pick ${p.name}${x.bad ? `, ${x.bad} to fix` : ''}`} title={`${x.bad ? `${x.bad} to fix. ` : ''}Click to pick several people at once`} onClick={() => act.tick(p.id)} className="wg-tick m-tap-ok" style={{ ...bare, height: '100%', padding: '0 5px 0 6px', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
        <span aria-hidden style={{ minWidth: 18, height: 18, borderRadius: ticked ? 4 : 9, boxSizing: 'border-box', padding: '0 2px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', ...(ticked ? { background: '#2D5240', color: '#fff', fontSize: 12 } : x.bad ? { background: k.stripes[0], color: '#1C2620', fontSize: 10 } : { background: k.up, boxShadow: `inset 0 0 0 1.5px ${p.color || k.muted}`, color: k.text, fontSize: 8.5, letterSpacing: -.2 }) }}>{ticked ? '✓' : x.bad ? `!${x.bad}` : initials(p.name)}</span>
      </button>
      <button type="button" data-testid="roster-person-name" className="m-tap-ok wg-name" aria-label={`${p.name}, ${p.job}`} onClick={() => act.person(p.id)} onPointerEnter={e => { if (e.pointerType === 'mouse') { const b = e.currentTarget.getBoundingClientRect(); act.peek(p.id, { x: b.right, y: b.top }) } }} onPointerLeave={() => act.peek(null)} style={{ ...bare, width: GRID.name - 30, flexShrink: 0, height: '100%', display: 'flex', alignItems: 'center', position: 'relative' }}>
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5, fontWeight: 600, color: p.gone ? k.muted : k.text }}>{p.name}</span>
        <span aria-hidden data-fit="" className="wg-fit" />
      </button>
      {cols.map(c => <ColCell key={c} x={x} c={c} k={k} />)}
    </div>
    {days.map((day, i) => {
      const st = states[i], off = st.leave && !st.leave.part ? st.leave : null, /* Leave took the shift off them: the word Leave says so, and the shift itself is in the open row. */ on = mine.filter(s => s.start_time.slice(0, 10) === day && (x.area === null || inArea(s, x.area)) && !(s.absent && off && !off.asked)), bit = st.leave?.part ? st.leave : null, cant = st.cant, other = near.includes(day)
      const bg = off && !off.asked ? k.leave : cant?.whole ? hatch : p.gone || !said ? k.paper : k.free, word = off?.word ?? cant?.word ?? (other ? 'Elsewhere' : '')
      return <div key={day} data-testid="roster-cell" data-staff-id={p.id} data-day={day} data-availability={cant ? (cant.whole ? 'cannot' : 'part') : said ? 'can' : undefined} data-leave={st.leave ? (st.leave.asked ? 'pending' : 'approved') : undefined} className="wg-cell" title={word || bit ? `${p.first}: ${[off?.word ?? bit?.word, cant?.full].filter(Boolean).join('. ') || word}` : undefined}
        style={{ position: 'relative', flex: `1 0 ${GRID.day}px`, minWidth: 0, display: 'flex', flexDirection: tall && on.length > 1 ? 'column' : 'row', gap: 2, padding: on.length && cant && !cant.whole ? '2px 2px 4px' : 2, boxSizing: 'border-box', borderLeft: day === today ? `2px solid ${k.accent}` : '1px solid ' + k.line, background: bg, ...(off?.asked ? { boxShadow: `inset 0 0 0 1.5px ${k.warn}` } : {}) }}>
        {/* Can't work: hatch over the whole cell, or along its foot for part of a day. Never on top of a chip. */}
        {cant && <span data-testid="roster-cant-work" data-staff-id={p.id} data-day={day} role="img" aria-label={`${p.name}, ${dayShort(day)}: ${cant.whole ? 'can’t work this day' : cant.full.replace(/^C/, 'c')}`} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: cant.whole ? '100%' : on.length ? 3 : 5, background: cant.whole ? undefined : hatch, pointerEvents: 'none' }} />}
        {on.map(s => <Chip key={s.id} also={!!x.area && areasOf(s)[0]?.id !== x.area} s={s} k={k} tall={tall && on.length === 1} width={(dayW - 6) / (tall ? 1 : on.length) - (bit ? 40 : 0)} stripe={stripeOf(s.area_id, areaIds, k)} bad={bad.length ? bad.filter(b => b.shift_id === s.id) : NONE} lit={editing === s.id} extra={s.area_name || s.role || null} onTap={act.tap} onCover={act.cover} />)}
        {off && <span data-testid="roster-leave-bar" data-staff-id={p.id} data-day={day} data-status={off.asked ? 'pending' : 'approved'} style={on.length ? { alignSelf: 'center', flexShrink: 0, fontSize: 10.5, fontWeight: 700, color: k.leaveInk } : { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', padding: '0 6px', fontSize: 11.5, fontWeight: 700, color: k.leaveInk, pointerEvents: 'none', whiteSpace: 'nowrap', overflow: 'hidden' }}>{on.length ? (off.asked ? 'Asked' : 'Leave') : off.word}</span>}
        {bit && <span data-testid="roster-leave-bar" data-staff-id={p.id} data-day={day} data-status={bit.asked ? 'pending' : 'approved'} style={{ order: 1, flex: '0 1 auto', minWidth: 0, display: 'flex', alignItems: 'center', padding: '0 4px', borderRadius: 4, background: k.leave, color: k.leaveInk, fontSize: 10.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', pointerEvents: 'none' }}>{bit.word}</span>}
        {!on.length && !p.gone && <button type="button" data-testid="roster-add" className="wg-add m-tap-ok" aria-label={`Add a shift for ${p.name}, ${dayShort(day)}${off?.word ?? cant?.full ?? word ? `. ${off?.word ?? cant?.full ?? word}` : ''}`} onClick={e => { const b = e.currentTarget.getBoundingClientRect(); act.empty(p.id, day, { x: b.left + b.width / 2, y: b.top + b.height / 2 }, x.area) }} style={{ ...bare, position: 'relative', zIndex: 1, flex: 1, height: '100%', display: 'flex', alignItems: 'center', gap: 4, padding: '0 4px', fontSize: 11.5, color: k.text, overflow: 'hidden', whiteSpace: 'nowrap' }}>
          {!off && word && <span style={{ fontWeight: 500, background: cant?.whole ? k.offB : undefined, borderRadius: 3, padding: cant?.whole ? '0 3px' : 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{word}</span>}
          <span aria-hidden className="wg-plus" style={{ marginLeft: 'auto', fontSize: 15, fontWeight: 700, color: k.accent, lineHeight: 1 }}>+</span>
        </button>}
      </div>
    })}
    {focus && <span aria-hidden style={{ position: 'absolute', inset: 0, zIndex: 5, border: `2px solid ${k.accent}`, pointerEvents: 'none' }} />}
  </div>
}, sameRow)

/** How long a finger rests on a shift before it can be dragged; let go without moving, that is press and hold. */
const LIFT_MS = 320
type InHand = { k: 'shift'; s: ShiftEntry; el: HTMLElement } | { k: 'usual'; u: Usual; el: HTMLElement }
export default function WeekGrid({ data, days: days0, rows, view, cols: cols0, onSort, shifts, breaches, editing, roomy, look, areas, foot, usual, brush, picked, focus, onTick, onTickAll, onShift, onCover, onEmpty, onPerson, onPeek, onDay, onOpen, onOpenDay, onAddOpen, onMove, onPlace, onBrush, onUsual, onMenu }: {
  data: DayLineData; days: string[]; rows: Row[]; view: View; /** The columns this person may see, in order. */ cols: Col[]; onSort: (k: SortBy) => void; shifts: ShiftEntry[]; breaches: RuleBreach[]; /** The shift on the panel. */ editing: string | null
  roomy: boolean; look: Look; areas: Array<{ id: string; name: string }>; /** Said under the last row, inside the scrolling box. */ foot?: ReactNode; /** null = no tray: the panel stands there. */ usual: Usual[] | null; /** Copies or a usual shift, waiting to be put down. */ brush: Brush | null; picked: ReadonlySet<string>; /** A row to bring into sight and ring. */ focus: string | null
  onTick: (id: string) => void; onTickAll: () => void; onShift: (id: string) => void; onCover: ((id: string) => void) | null; onEmpty: (staffId: string, day: string, at: Spot2, area: string | null) => void; onPerson: (id: string) => void; onPeek: (id: string | null, at?: Spot2) => void; onDay: (day: string) => void; onOpen: (id: string) => void; /** All of a day's open shifts, as a list. */ onOpenDay: (day: string) => void; /** null = this person may not add an open shift. */ onAddOpen: (() => void) | null
  /** Dropped on another cell. `area` is the band it landed in, when grouped by area. */ onMove: (shiftId: string, staffId: string, day: string, copy: boolean, area: string | null) => void; onPlace: (u: Usual, staffId: string, day: string, area: string | null) => void; /** What is in the hand, put on these days of one row. */ onBrush: (staffId: string, days: string[], area: string | null) => void; /** Pick a usual shift up, or put it back. */ onUsual: (u: Usual | null) => void; onMenu: (m: MenuFor, at: Spot2) => void
}) {
  // The same days and the same columns, however often the lists are made again: a new list drew all 35 rows again, five times as a week opened.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- what is in the list, not the list
  const days = useMemo(() => days0, [days0.join()]), cols = useMemo(() => cols0, [cols0.join()])
  const k = LOOKS[look], h = roomy ? GRID.roomy : GRID.compact, left = leftWidth(cols), box = useRef<HTMLDivElement>(null), ghost = useRef<HTMLDivElement>(null), [room, setRoom] = useState<number | null>(typeof window === 'undefined' ? 1050 : null), [shut, setShut] = useState<ReadonlySet<string>>(new Set())
  // The room is measured before the rows are drawn, so they are drawn once, at their own width.
  useLayoutEffect(() => { const el = box.current; if (!el) return; const f = () => setRoom(el.clientWidth); f(); const o = new ResizeObserver(f); o.observe(el); return () => o.disconnect() }, [])
  const dayW = Math.max(GRID.day, ((room ?? 0) - left) / days.length), hatch = hatchOf(k)
  // Each person's own list keeps its identity while nothing on it changed, so their row is left alone.
  const kept = useRef(new Map<string, ShiftEntry[]>()), keptBad = useRef(new Map<string, RuleBreach[]>())
  const mine = useMemo(() => { const m = new Map<string, ShiftEntry[]>(); for (const s of shifts) { const was = m.get(s.staff_member_id); if (was) was.push(s); else m.set(s.staff_member_id, [s]) } for (const [id, v] of m) { v.sort((a, b) => a.start_time.localeCompare(b.start_time)); const was = kept.current.get(id); if (was && was.length === v.length && was.every((s, i) => s === v[i])) m.set(id, was) } kept.current = m; return m }, [shifts])
  const bad = useMemo(() => { const m = new Map<string, RuleBreach[]>(); for (const b of breaches) if (b.shift_id && b.staff_member_id) m.set(b.staff_member_id, [...(m.get(b.staff_member_id) ?? []), b]); for (const [id, v] of m) { const was = keptBad.current.get(id); if (was && JSON.stringify(was) === JSON.stringify(v)) m.set(id, was) } keptBad.current = m; return m }, [breaches])
  const near = useMemo(() => { const m = new Map<string, string>(); for (const s of data.check.near) m.set(s.staff_member_id, (m.get(s.staff_member_id) ?? '') + s.start_time.slice(0, 10) + ' '); return m }, [data.check.near])
  const areaIds = useMemo(() => areas.map(a => a.id), [areas]), said = useMemo(() => new Set(data.check.unavailable.map(r => r.staff_member_id)), [data.check.unavailable])
  const people = useMemo(() => [...new Set(rows.map(x => x.p.id))], [rows]), who = people.join(), daysKey = days.join()
  // A person's seven days change only when leave or availability does, so they are worked out once.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `who` and `daysKey` stand for the lists, which are new arrays each time
  const states = useMemo(() => new Map(people.map(id => [id, days.map(d => cellState(id, d, data.away, data.check.unavailable))])), [who, daysKey, data.away, data.check.unavailable])
  // The handlers never change, so they never draw a row again.
  const now = useRef({ onShift, onCover, onEmpty, onPerson, onTick, onPeek, onMove, onPlace, onBrush, onUsual, onMenu, brush, shifts, data, days }); now.current = { onShift, onCover, onEmpty, onPerson, onTick, onPeek, onMove, onPlace, onBrush, onUsual, onMenu, brush, shifts, data, days }
  const used = useRef(false), swallow = () => { if (used.current) { used.current = false; return true } return false }, canCover = !!onCover
  const act = useMemo<Acts>(() => ({ tap: id => { if (!swallow()) now.current.onShift(id) }, cover: canCover ? id => now.current.onCover?.(id) : null, empty: (a, b, c, d) => { if (!swallow()) now.current.onEmpty(a, b, c, d) }, person: id => { if (!swallow()) now.current.onPerson(id) }, tick: id => now.current.onTick(id), peek: (id, p) => now.current.onPeek(id, p) }), [canCover])
  // The shift on the panel, or the person asked for, is brought into sight, once.
  // Asked once the box has a height (it has none for a moment when Week opens), and never further than to just under the day row: it used to slide the shift beneath the headings.
  useEffect(() => {
    const c = box.current; if (!editing || !c) return
    const f = new ResizeObserver(() => {
      if (c.clientHeight < 120) return
      f.disconnect()
      const el = c.querySelector<HTMLElement>(`[data-shift="${CSS.escape(editing)}"]`); if (!el) return
      const o = c.getBoundingClientRect(), b = el.getBoundingClientRect(), to = intoSight({ top: b.top - o.top, bottom: b.bottom - o.top, left: b.left - o.left, right: b.right - o.left }, { w: o.width, h: o.height, head: GRID.head, side: left })
      if (to.x || to.y) c.scrollBy({ left: to.x, top: to.y })
    })
    f.observe(c); return () => f.disconnect()
  }, [editing, left])
  useEffect(() => {
    const c = box.current; if (!focus || !c) return
    const f = new ResizeObserver(() => { if (c.clientHeight < 120) return; f.disconnect(); const el = c.querySelector(`[data-person="${CSS.escape(focus)}"]`); if (el) { const o = c.getBoundingClientRect(), b = el.getBoundingClientRect(); c.scrollBy({ top: b.top - o.top - o.height / 2 }) } })
    f.observe(c); return () => f.disconnect()
  }, [focus])

  // ── In the hand ── Plain DOM, not React: a drag over 35 rows must not draw 35 rows.
  const stop = useRef<(() => void) | null>(null); useEffect(() => () => stop.current?.(), [])
  const cellUnder = (x: number, y: number) => document.elementsFromPoint(x, y).map(e => (e as HTMLElement).closest?.<HTMLElement>('[data-testid="roster-cell"]')).find(e => e && box.current?.contains(e) && e.dataset.staffId !== 'open') ?? null
  const areaOf = (c: HTMLElement) => c.closest<HTMLElement>('[data-area]')?.dataset.area ?? null
  const grab = (e: RPointer<HTMLElement>, hand: InHand) => {
    const id = e.pointerId, at0 = e.timeStamp, x0 = e.clientX, y0 = e.clientY, touch = e.pointerType === 'touch', g = ghost.current!, b = box.current!, el = hand.el, r = el.getBoundingClientRect()
    let live = false, ready = !touch, x = x0, y = y0, cell: HTMLElement | null = null, copy = e.ctrlKey || e.altKey || e.metaKey, raf = 0, fitDay = '', fits = new Map<string, { ok: boolean; word: string; why: string | null }>()
    const span = (day: string): [string, string, number] => { if (hand.k === 'shift') { const d = hand.s.start_time.slice(0, 10), a = minuteOf(d, hand.s.start_time), z = minuteOf(d, hand.s.end_time); return [at(day, a), at(day, z), Number(hand.s.break_minutes) || 0] } const a = minuteOf(day, `${day}T${hand.u.start}`), z = minuteOf(day, `${day}T${hand.u.end}`); return [at(day, a), at(day, z <= a ? z + 1440 : z), hand.u.break_minutes] }
    const say = (day: string) => { if (day === fitDay) return; fitDay = day; const n = now.current, c = freeCheck(hand.k === 'shift' ? n.shifts.filter(s => s.id !== hand.s.id || copy) : n.shifts, n.data.check), [a, z, brk] = span(day); fits = new Map()
      b.querySelectorAll<HTMLElement>('[data-fit]').forEach(t => { const pid = t.closest<HTMLElement>('[data-person]')!.dataset.person!, f = fits.get(pid) ?? fitFor(pid, a, z, c, [], brk); fits.set(pid, f); t.textContent = f.word; t.dataset.fit = f.ok ? 'ok' : 'no' }) }
    const begin = () => { live = true; used.current = true; now.current.onPeek(null); el.style.opacity = '.45'; b.dataset.dragging = ''; g.style.display = 'block'; g.style.width = `${Math.max(90, r.width)}px`; say(hand.k === 'shift' ? hand.s.start_time.slice(0, 10) : now.current.days[0]) }
    const paint = () => { raf = 0; const next = cellUnder(x, y); if (next !== cell) { cell?.classList.remove('wg-over'); cell = next; cell?.classList.add('wg-over') } if (cell) say(cell.dataset.day!)
      const f = cell ? fits.get(cell.dataset.staffId!) : null, p = cell ? now.current.data.people.find(q => q.id === cell!.dataset.staffId) : null, t = hand.k === 'shift' ? timesOf(hand.s) : usualTimes(hand.u)
      g.style.transform = `translate(${x + 10}px, ${y + 8}px)`; (g.firstChild as HTMLElement).textContent = `${copy && hand.k === 'shift' ? 'Copy ' : ''}${t}`; (g.lastChild as HTMLElement).textContent = cell && p ? `${p.first}, ${dayShort(cell.dataset.day!)}. ${f?.ok ? 'Free.' : f ? f.word + (f.why ? `: ${f.why}.` : '.') : ''}` : 'Not on a day'; g.dataset.ok = f ? String(f.ok) : '' }
    // A shift picked up near an edge does not set the week scrolling under it: only coming back to an edge does.
    let away = false
    const edge = () => { const c = b.getBoundingClientRect(); if (live) { const dy = y > c.bottom - 30 ? 9 : y < c.top + GRID.head + 24 && y > c.top - 40 ? -9 : 0, dx = x > c.right - 26 && x < c.right + 40 ? 10 : 0; if (!dy && !dx) away = true; else if (away) { b.scrollBy(dx, dy); if (!raf) raf = requestAnimationFrame(paint) } } tick = requestAnimationFrame(edge) }
    let tick = requestAnimationFrame(edge)
    const timer = touch ? setTimeout(() => { ready = true; try { navigator.vibrate?.(12) } catch { /* no buzz */ } }, LIFT_MS) : undefined
    const mv = (ev: PointerEvent) => { if (ev.pointerId !== id) return; x = ev.clientX; y = ev.clientY; copy = ev.ctrlKey || ev.altKey || ev.metaKey; const far = Math.hypot(x - x0, y - y0); if (ev.timeStamp - at0 >= LIFT_MS) ready = true; if (!ready) { if (far > 9) end(); return } if (!live) { if (far < 5) return; begin() } if (!raf) raf = requestAnimationFrame(paint) }
    const hold = (ev: TouchEvent) => { if (ready) ev.preventDefault() }
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); end() } else if (['Control', 'Alt', 'Meta'].includes(ev.key) && live) { ev.preventDefault(); copy = ev.type === 'keydown'; fitDay = ''; if (!raf) raf = requestAnimationFrame(paint) } }
    const end = () => { clearTimeout(timer); cancelAnimationFrame(raf); cancelAnimationFrame(tick); el.style.opacity = ''; delete b.dataset.dragging; g.style.display = 'none'; cell?.classList.remove('wg-over'); b.querySelectorAll<HTMLElement>('[data-fit]').forEach(t => { if (t.textContent) { t.textContent = ''; t.dataset.fit = '' } }); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', no); window.removeEventListener('touchmove', hold); window.removeEventListener('keydown', key, true); window.removeEventListener('keyup', key, true); stop.current = null }
    const up = (ev: PointerEvent) => { if (ev.pointerId !== id) return; const was = live, held = touch && (ready || ev.timeStamp - at0 >= LIFT_MS) && !live, c = was ? cellUnder(ev.clientX, ev.clientY) : null; end()
      // The click that follows a finger comes a moment after it lifts: the next press clears this, or half a second does. It used to be cleared first, and the panel opened over the menu.
      setTimeout(() => { used.current = false }, touch ? 500 : 0)
      if (held && hand.k === 'shift') { ownPress(); now.current.onMenu({ k: 'shift', id: hand.s.id }, { x: x0, y: y0 }); return }
      if (!was || !c) return
      if (hand.k === 'usual') { now.current.onPlace(hand.u, c.dataset.staffId!, c.dataset.day!, areaOf(c)); return }
      if (copy || c.dataset.staffId !== hand.s.staff_member_id || c.dataset.day !== hand.s.start_time.slice(0, 10) || (areaOf(c) !== null && !inArea(hand.s, areaOf(c)!))) now.current.onMove(hand.s.id, c.dataset.staffId!, c.dataset.day!, copy, areaOf(c)) }
    const no = () => end()
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', no); window.addEventListener('touchmove', hold, { passive: false }); window.addEventListener('keydown', key, true); window.addEventListener('keyup', key, true); stop.current = end
  }
  /** With something in the hand between clicks: press a cell, or drag along a row, and it goes on each day passed over. */
  const stamp = (e: RPointer<HTMLElement>, first: HTMLElement) => {
    e.preventDefault(); used.current = true
    const id = e.pointerId, staff = first.dataset.staffId!, area = areaOf(first), row = first.parentElement!; let last = first.dataset.day!
    const show = () => { const on = daysBetween(now.current.days, first.dataset.day!, last); row.querySelectorAll<HTMLElement>('[data-testid="roster-cell"]').forEach(c => c.classList.toggle('wg-over', on.includes(c.dataset.day!))) }
    const mv = (ev: PointerEvent) => { if (ev.pointerId !== id) return; const c = [...row.querySelectorAll<HTMLElement>('[data-testid="roster-cell"]')].find(q => { const r = q.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX < r.right }); if (c && c.dataset.day !== last) { last = c.dataset.day!; show() } }
    const end = () => { row.querySelectorAll('.wg-over').forEach(c => c.classList.remove('wg-over')); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', end); stop.current = null; setTimeout(() => { used.current = false }, 0) }
    const up = (ev: PointerEvent) => { if (ev.pointerId !== id) return; const on = daysBetween(now.current.days, first.dataset.day!, last); end(); now.current.onBrush(staff, on, area) }
    show(); window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', end); stop.current = end
  }
  const down = (e: RPointer<HTMLDivElement>) => {
    const t = e.target as HTMLElement; if (e.button !== 0 || t.closest('[data-testid="shift-cover-button"],[data-testid="roster-select"],a')) return
    used.current = false
    const cell = t.closest<HTMLElement>('[data-testid="roster-cell"]'), chip = t.closest<HTMLElement>('.wg-chip')
    if (brush && cell && cell.dataset.staffId !== 'open') { stamp(e, cell); return }
    if (chip && chip.dataset.staffId !== 'open') { const s = shifts.find(q => q.id === chip.dataset.shiftId); if (s && !heldFast(s)) grab(e, { k: 'shift', s, el: chip }); else if (s && e.pointerType === 'touch') press(e, { k: 'shift', id: s.id }) }
    else if (e.pointerType === 'touch') { const n = t.closest<HTMLElement>('[data-testid="roster-person-name"]'); if (n) press(e, { k: 'person', id: n.closest<HTMLElement>('[data-person]')!.dataset.person! }); else if (cell && cell.dataset.staffId !== 'open') press(e, { k: 'empty', staff: cell.dataset.staffId!, day: cell.dataset.day!, area: areaOf(cell) }) }
  }
  /** Press and hold on a phone or tablet: the same menu as a right click. */
  const press = (e: RPointer<HTMLElement>, m: MenuFor) => { const x = e.clientX, y = e.clientY; holdPress({ x, y, at: e.timeStamp }, () => { now.current.onMenu(m, { x, y }) }) }
  const menu = (e: RMouse<HTMLDivElement>) => {
    const t = e.target as HTMLElement, chip = t.closest<HTMLElement>('.wg-chip'), cell = t.closest<HTMLElement>('[data-testid="roster-cell"]'), row = t.closest<HTMLElement>('[data-person]'), p = { x: e.clientX, y: e.clientY }
    if (chip && chip.dataset.staffId === 'open') { e.preventDefault(); onOpen(chip.dataset.shiftId!) } else if (chip) { e.preventDefault(); onMenu({ k: 'shift', id: chip.dataset.shiftId! }, p) } else if (cell && cell.dataset.staffId !== 'open') { e.preventDefault(); onMenu({ k: 'empty', staff: cell.dataset.staffId!, day: cell.dataset.day!, area: areaOf(cell) }, p) } else if (row) { e.preventDefault(); onMenu({ k: 'person', id: row.dataset.person! }, p) }
  }

  const open = data.open.filter(o => days.includes(o.start.slice(0, 10))), all = people.length > 0 && people.every(id => picked.has(id)), headCell: CSSProperties = { ...bare, height: '100%', boxSizing: 'border-box', padding: '0 3px', fontSize: 11.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
  let band: string | null = null; const size = new Map<string, number>(); { let b = ''; for (const x of rows) { if (x.heading) b = x.heading; if (b) size.set(b, (size.get(b) ?? 0) + 1) } }
  const css = `.wg-plus{opacity:0}.wg-add:hover .wg-plus,.wg-add:focus-visible .wg-plus{opacity:1}.wg-add:hover{box-shadow:inset 0 0 0 1.5px ${k.accent};border-radius:4px}.wg-chip:hover{filter:brightness(1.1)}.wg-main:focus-visible,.wg-add:focus-visible,.wg-name:focus-visible,.wg-tick:focus-visible{outline:2px solid ${k.ring};outline-offset:-2px}
.wg-cover{opacity:0}.wg-chip:hover .wg-cover,.wg-cover:focus-visible{opacity:1}.wg-over{box-shadow:inset 0 0 0 2px ${k.ring}!important}[data-dragging] .wg-cover{display:none}
.wg-fit{position:absolute;${cols.length ? 'left:calc(100% + 2px)' : 'right:2px'};z-index:2;padding:0 4px;border-radius:4px;font-size:10.5px;font-weight:700;pointer-events:none}.wg-fit[data-fit=ok]{background:${k.free};color:${k.text}}.wg-fit[data-fit=no]{background:${k.leave};color:${k.leaveInk}}
.wg-box{scrollbar-width:thin;scrollbar-color:${k.muted} ${k.up}}@media (hover:none){.wg-plus{opacity:.75}.wg-cover{opacity:1}}`
  return <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', background: k.paper, color: k.text, fontSize: 12 }}>
    <style>{css}</style>
    <div ref={box} data-testid="roster-grid" data-view={view.group === 'area' ? 'area' : 'person'} data-from={days[0]} data-to={days[days.length - 1]} data-line-box data-week-grid data-look={look} tabIndex={0} aria-label="The week by person. Scroll to see more people or days." className="wg-box" onPointerDown={down} onContextMenu={menu} style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'auto', position: 'relative', overscrollBehavior: 'contain', userSelect: 'none', WebkitUserSelect: 'none', cursor: brush ? 'copy' : undefined } as CSSProperties}>
      <div style={{ minWidth: left + GRID.day * days.length }}>
        <div data-day-row style={{ display: 'flex', position: 'sticky', top: 0, zIndex: 10, height: GRID.head, background: k.up, borderBottom: '1px solid ' + k.line, boxSizing: 'border-box' }}>
          <div style={{ position: 'sticky', left: 0, zIndex: 11, width: left, flexShrink: 0, display: 'flex', alignItems: 'center', background: k.up, borderRight: '1px solid ' + k.line, boxSizing: 'border-box' }}>
            <button type="button" data-testid="roster-select-all" aria-pressed={all} aria-label={all ? 'Pick nobody' : 'Pick everyone shown'} title={all ? 'Pick nobody' : 'Pick everyone shown'} onClick={onTickAll} className="m-tap-ok" style={{ ...bare, height: '100%', width: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><span aria-hidden style={{ width: 13, height: 13, borderRadius: 3, border: `1.5px solid ${k.muted}`, background: all ? '#2D5240' : k.paper, color: '#fff', fontSize: 10, lineHeight: '13px', textAlign: 'center' }}>{all ? '✓' : ''}</span></button>
            {(['name', ...cols] as SortBy[]).map(c => { const on = view.sort === c, col = c === 'name' ? null : COLS[c as Col], label = col ? col.short ?? col.label : peopleWords(rows), say = col ? col.say ?? col.label.toLowerCase() : 'name'
              return <button key={c} type="button" data-testid="roster-sort" data-col={c} data-dir={on ? (view.down ? 'down' : 'up') : undefined} className="m-tap-ok" onClick={() => onSort(c)} aria-label={`Sort by ${say}`} aria-pressed={on} title={col ? `${col.help}. Click to sort.` : 'Click to sort by name'} style={{ ...headCell, width: col ? col.slim : GRID.name - 30, flexShrink: 0, textAlign: col && ['hours', 'agreed', 'diff'].includes(c) ? 'right' : 'left', fontWeight: on ? 700 : 500, color: on ? k.text : k.muted }}>{label}{on ? (view.down ? '↓' : '↑') : ''}</button> })}
          </div>
          {days.map(d => { const hol = holidayOf(data.needs.find(n => n.date === d)), today = d === data.today
            return <button key={d} type="button" data-testid="roster-day-heading" data-day={d} data-holiday={hol ?? undefined} className="m-tap-ok" onClick={() => onDay(d)} aria-label={`Open ${dayShort(d)}${today ? ', today' : ''}${hol ? `, ${hol}` : ''}`} title={`${dayName(d)}${hol ? `, ${hol}` : ''}. Click to open the day.`} style={{ ...headCell, flex: `1 0 ${GRID.day}px`, minWidth: 0, display: 'flex', alignItems: 'center', gap: 5, padding: '0 5px', borderLeft: today ? `2px solid ${k.accent}` : '1px solid ' + k.line, fontSize: 12.5, fontWeight: today ? 700 : 600, color: k.text }}>
              <span style={today ? { background: k.accent, color: k.paper, borderRadius: 3, padding: '1px 5px', flexShrink: 0 } : { flexShrink: 0 }}>{dayName(d).slice(0, 3)} {Number(d.slice(8, 10))}</span>{today && !hol && <span style={{ fontSize: 11, fontWeight: 700, color: k.accent }}>Today</span>}{hol && <span style={{ fontSize: 11, fontWeight: 600, color: k.warnInk, overflow: 'hidden', textOverflow: 'ellipsis' }}>{hol}{today ? ', today' : ''}</span>}
            </button> })}
        </div>
        <div data-open-row data-testid="roster-open-row" style={{ display: 'flex', height: h, borderBottom: '1px solid ' + k.line, boxSizing: 'border-box' }}>
          <div style={{ position: 'sticky', left: 0, zIndex: 4, width: left, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6, padding: '0 8px', background: k.paper, borderRight: '1px solid ' + k.line, boxSizing: 'border-box', fontSize: 12.5, fontWeight: 700, color: k.open, boxShadow: `inset 3px 0 0 ${k.warn}` }}>Open shifts<span style={{ fontWeight: 600, color: k.muted }}>{open.length}</span></div>
          {days.map(d => { const list = open.filter(o => o.start.slice(0, 10) === d).sort((a, b) => Number(b.asked > 0) - Number(a.asked > 0)), n = openFit(list.map(o => ({ start_time: o.start, end_time: o.end, asked: o.asked })), dayW - 6), on = list.slice(0, n), more = list.length - n
            return <div key={d} data-testid="roster-cell" data-staff-id="open" data-day={d} style={{ flex: `1 0 ${GRID.day}px`, minWidth: 0, display: 'flex', gap: 2, padding: 2, boxSizing: 'border-box', borderLeft: d === data.today ? `2px solid ${k.accent}` : '1px solid ' + k.line }}>
              {on.map(o => { const t = { start_time: o.start, end_time: o.end }, w = chipWords(t, more || on.length > 2 ? 0 : (dayW - 6) / on.length - 44, null)
                return <button key={o.id} type="button" className="wg-chip m-tap-ok" data-testid="shift-chip" data-shift-id={o.id} data-staff-id="open" data-day={d} data-start={o.start.slice(11, 16)} data-end={o.end.slice(11, 16)} data-open-shift={o.id} onClick={() => onOpen(o.id)} aria-label={`Open shift, ${dayName(d)}, ${timesOf(t)}${o.role ? `, ${o.role}` : ''}${o.asked ? `, ${o.asked} asked for it` : ', nobody has asked yet'}`} title={`Open shift, ${timesOf(t)}${o.role ? `, ${o.role}` : ''}${o.asked ? `, ${o.asked} asked for it` : ''}`} style={{ ...bare, flex: '1 1 0', minWidth: 0, height: '100%', boxSizing: 'border-box', borderRadius: 5, border: `1.5px dashed ${k.warn}`, background: k.paper, color: k.open, display: 'flex', alignItems: 'center', gap: 3, padding: list.length > 1 ? '0 2px' : '0 4px', justifyContent: list.length > 1 ? 'center' : undefined, fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden' }}><b style={{ fontVariantNumeric: 'tabular-nums' }}>{w.time}</b>{list.length === 1 && <span style={{ fontSize: 10.5, fontWeight: 700, border: `1px solid ${k.warn}`, borderRadius: 3, padding: '0 3px' }}>Open</span>}{o.asked > 0 && (list.length === 1 ? <span style={{ fontSize: 11 }}>{o.asked} asked</span> : <span aria-hidden style={{ flexShrink: 0, borderRadius: 7, padding: '0 3px', background: k.stripes[0], color: '#1C2620', fontSize: 10.5, lineHeight: '14px' }}>{o.asked}</span>)}</button> })}
              {more > 0 && <button type="button" data-testid="roster-open-more" data-day={d} data-count={more} className="wg-main m-tap-ok" aria-label={`All ${list.length} open shifts, ${dayShort(d)}`} title={`${list.length} open shifts. Click for the list.`} onClick={() => onOpenDay(d)} style={{ ...bare, flex: n ? '0 0 auto' : 1, height: '100%', boxSizing: 'border-box', padding: '0 5px', borderRadius: 5, background: k.up, color: k.open, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', textAlign: 'center' }}>{n ? `+${more}` : `${more} open`}</button>}
              {!list.length && onAddOpen && <button type="button" data-testid="roster-add" className="wg-add m-tap-ok" aria-label={`Add an open shift, ${dayShort(d)}`} onClick={onAddOpen} style={{ ...bare, flex: 1, height: '100%', display: 'flex', alignItems: 'center', padding: '0 4px', color: k.open }}><span aria-hidden className="wg-plus" style={{ marginLeft: 'auto', fontSize: 15, fontWeight: 700, lineHeight: 1 }}>+</span></button>}
            </div> })}
        </div>
        {(room === null ? [] : rows).map(x => { if (x.heading) band = x.heading; const b = band, closed = !!b && shut.has(b)
          return <div key={x.key}>
            {x.heading && <button type="button" className="m-tap-ok" aria-expanded={!closed} onClick={() => setShut(v => { const n = new Set(v); if (n.has(b!)) n.delete(b!); else n.add(b!); return n })} style={{ ...bare, display: 'block', width: '100%', background: k.up, borderBottom: '1px solid ' + k.line, height: 22 }}><b style={{ position: 'sticky', left: 0, padding: '0 8px', fontSize: 12 }}><span aria-hidden style={{ display: 'inline-block', width: 12 }}>{closed ? '▸' : '▾'}</span>{x.heading} <span style={{ fontWeight: 500, color: k.muted }}>{size.get(x.heading)}</span></b></button>}
            {!closed && <PersonRow x={x} k={k} said={said.has(x.p.id)} days={days} cols={cols} left={left} h={h} dayW={dayW} mine={mine.get(x.p.id) ?? EMPTY} near={near.get(x.p.id) ?? ''} states={states.get(x.p.id)!} bad={bad.get(x.p.id) ?? NONE} areaIds={areaIds} editing={editing && mine.get(x.p.id)?.some(s => s.id === editing) ? editing : null} ticked={picked.has(x.p.id)} focus={focus === x.p.id} today={data.today} hatch={hatch} act={act} />}
          </div> })}
        {!rows.length && <p style={{ position: 'sticky', left: 0, width: (room ?? 0) - 24, fontSize: 14, padding: '10px 12px', margin: 0 }}>{data.people.length ? 'Nobody fits what you picked. Clear the search or the filter in the tool row.' : <>Nobody is on your team yet. <a href="/dashboard/staff" style={{ color: 'inherit' }}>Add your staff first.</a></>}</p>}
        {foot && <div style={{ position: 'sticky', left: 0, width: Math.max(200, (room ?? 0) - 24), padding: '6px 12px', fontSize: 13 }}>{foot}</div>}
      </div>
    </div>
    {/* The usual shifts, to drag onto a day or pick up. They stand in the strip kept clear for the app's two round buttons. */}
    {usual && <aside data-usual-tray aria-label="Usual shifts" style={{ width: GRID.rail, flexShrink: 0, boxSizing: 'border-box', borderLeft: '1px solid ' + k.line, background: k.up, padding: '5px 5px 0', overflow: 'hidden' }}>
      <p style={{ margin: '0 0 5px', fontSize: 11, lineHeight: 1.25, color: k.muted }}>Usual shifts</p>
      {usual.map(u => { const key = u.start + u.end, on = brush?.usual === key
        return <button key={key} type="button" className="m-tap-ok wg-main" aria-pressed={on} title={`${usualTimes(u)}. Drag it onto a day, or click it and then click days.`} aria-label={`Usual shift, ${usualTimes(u)}`} onPointerDown={e => { if (e.button === 0) { used.current = false; grab(e, { k: 'usual', u, el: e.currentTarget }) } }} onClick={() => { if (!swallow()) onUsual(on ? null : u) }} style={{ ...bare, display: 'block', width: '100%', height: 26, marginBottom: 4, borderRadius: 5, background: on ? k.paper : k.shift, color: on ? k.text : '#fff', border: on ? `2px solid ${k.ring}` : `1px solid ${k.edge}`, fontSize: 11.5, fontWeight: 700, textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden', cursor: 'grab', touchAction: 'none' }}>{chipTimes(usualShift(u))[1]}</button> })}
      {!usual.length && <p style={{ margin: 0, fontSize: 11, lineHeight: 1.3, color: k.muted }}>Times you use twice show here.</p>}
    </aside>}
    <div ref={ghost} data-ghost aria-hidden className="wg-ghost" style={{ display: 'none', position: 'fixed', left: 0, top: 0, zIndex: 1100, pointerEvents: 'none', willChange: 'transform' }}><b style={{ display: 'inline-block', background: '#2D5240', color: '#fff', border: '1.5px solid #9AD0B2', borderRadius: 6, padding: '4px 8px', fontSize: 12.5, whiteSpace: 'nowrap', boxShadow: '0 8px 22px rgba(0,0,0,.35)' }} /><span style={{ display: 'block', width: 'max-content', maxWidth: 260, marginTop: 3, background: '#1C2620', color: '#fff', borderRadius: 6, padding: '4px 8px', fontSize: 12.5, lineHeight: 1.35 }} /></div>
  </div>
}
export const usualShift = (u: Usual) => ({ start_time: `2027-01-04T${u.start}:00`, end_time: `2027-01-0${u.end <= u.start ? 5 : 4}T${u.end}:00` })
export const usualTimes = (u: Usual) => timesOf(usualShift(u))
