'use client'
/**
 * TEAM-7 — the week by person, as a manager of 35 needs it: one slim row each, the name and its columns held still on the left, the day row held
 * still on top, and a cell for every day. A cell says what the day is before any shift is on it (can work, can't work, leave) and holds the
 * shifts as solid chips. Open shifts are the first row. It draws only: every change goes back to the schedule as before.
 */
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { dayName, dayShort, minuteOf, timesOf } from '@/lib/staff/dayline'
import type { DayLineData } from '@/lib/staff/dayline-load'
import type { ShiftEntry } from '@/lib/staff/roster'
import { cellState, chipWords, GRID, holidayOf, initials, type CellState } from '@/lib/staff/schedule-grid'
import { hatchOf, LOOKS, stripeOf, type Colours, type Look } from '@/lib/staff/schedule-look'
import { COLS, inArea, type Col, type Row, type SortBy, type View } from '@/lib/staff/schedule-rows'
import { LockMark } from './dayline-bits'
import type { RuleBreach } from './RosterRuleCheck'

const plain: CSSProperties = { background: 'none', border: 'none', padding: 0, margin: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', minHeight: 0, minWidth: 0 }
const hide: CSSProperties = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }
export const leftWidth = (cols: Col[]) => GRID.name + cols.reduce((t, c) => t + COLS[c].slim, 0)

interface ChipIn { s: ShiftEntry; k: Colours; width: number; tall: boolean; stripe: string | null; bad: string[]; lit: boolean; extra: string | null; onTap: (id: string) => void }
/** One shift. Solid, white words, the time in bold; never told apart by colour alone: every state has a word or a mark with a label. */
const Chip = memo(function Chip({ s, k, width, tall, stripe, bad, lit, extra, onTap }: ChipIn) {
  const day = s.start_time.slice(0, 10), a = minuteOf(day, s.start_time), z = minuteOf(day, s.end_time), brk = Number(s.break_minutes) || 0
  const gone = !!s.absent, no = !!s.declined_at, marks = (s.locked ? 15 : 0) + (bad.length ? 20 : 0) + (s.confirmed_by_staff ? 11 : 0), room = width - 10 - marks
  const w = chipWords(s, tall ? room : room, tall ? null : extra), at = brk > 0 ? (s.break_at ? minuteOf(day, `${day}T${s.break_at}`) + (minuteOf(day, `${day}T${s.break_at}`) < a ? 1440 : 0) : a + (z - a - brk) / 2) : null
  const label = `${s.staff_name}, ${dayShort(day)}, ${timesOf(s)}${extra ? ', ' + extra : ''}${brk ? `, ${brk} minute break` : ''}${s.locked ? ', locked' : ''}${gone ? ', absent' : no ? ', said they can’t' : s.confirmed_by_staff ? ', confirmed' : ''}${bad.length ? `. ${bad.length} to fix: ${bad.join(' ')}` : ''}`
  return <button type="button" className="wg-chip m-tap-ok" data-testid="shift-chip" data-shift={s.id} data-shift-id={s.id} data-staff-id={s.staff_member_id} data-day={day} data-start={s.start_time.slice(11, 16)} data-end={s.end_time.slice(11, 16)} data-locked={s.locked ? 'true' : undefined} data-alerts={bad.length} aria-label={label} title={label} onClick={e => { e.stopPropagation(); onTap(s.id) }} onContextMenu={e => e.preventDefault()}
    style={{ ...plain, position: 'relative', flex: '1 1 0', minWidth: 0, height: '100%', boxSizing: 'border-box', borderRadius: 5, overflow: 'hidden', display: 'flex', flexDirection: tall ? 'column' : 'row', alignItems: tall ? 'flex-start' : 'center', justifyContent: tall ? 'center' : 'flex-start', gap: tall ? 0 : 5, padding: `0 4px 0 ${stripe ? 7 : 5}px`, fontSize: 12, lineHeight: tall ? 1.25 : 1, whiteSpace: 'nowrap',
      background: gone ? k.paper : k.shift, color: gone ? k.text : '#fff', border: gone ? `1.5px dashed ${k.warn}` : bad.length || no ? `2px solid ${k.stripes[0]}` : `1px solid ${k.edge}`, boxShadow: lit ? `0 0 0 2px ${k.paper}, 0 0 0 4px ${k.ring}` : undefined, zIndex: lit ? 3 : 1 }}>
      {stripe && <span aria-hidden style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: stripe }} />}
      <span style={{ display: 'flex', alignItems: 'center', gap: 3, minWidth: 0, maxWidth: '100%' }}>
        {s.locked && <LockMark />}
        <b style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', overflow: 'hidden', textOverflow: 'clip' }}>{gone ? 'Absent' : no ? 'Can’t' : w.time}</b>
        {s.confirmed_by_staff && !gone && !no && <span aria-hidden>✓</span>}
        {bad.length > 0 && <span aria-hidden style={{ flexShrink: 0, background: k.stripes[0], color: '#1C2620', borderRadius: 8, padding: '1px 4px', fontSize: 10.5, fontWeight: 700, lineHeight: 1.1 }}>!{bad.length}</span>}
        {!tall && w.extra && <span style={{ fontWeight: 400, opacity: .92, overflow: 'hidden', textOverflow: 'ellipsis' }}>{w.extra}</span>}
      </span>
      {tall && extra && <span style={{ fontWeight: 400, fontSize: 11.5, opacity: .92, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>{extra}{s.locked ? ' · Locked' : ''}</span>}
      {/* The break is a notch in the foot of the chip, where in the shift it falls. */}
      {at !== null && !gone && z > a && <span aria-hidden style={{ position: 'absolute', bottom: 0, height: 4, left: `${Math.max(4, Math.min(92, ((at - a) / (z - a)) * 100))}%`, width: Math.max(4, Math.min(14, (brk / (z - a)) * width)), background: k.paper, borderRadius: '2px 2px 0 0' }} />}
    </button>
})

interface RowIn { x: Row; k: Colours; /** They have told the shop when they can't work, so a clear day is a day they can. */ said: boolean; days: string[]; cols: Col[]; left: number; h: number; dayW: number; mine: Map<string, ShiftEntry[]>; near: Map<string, number>; states: CellState[]; badOf: Map<string, string[]>; areaIds: string[]; editing: string | null; today: string; hatch: string; onShift: (id: string) => void; onEmpty: (staffId: string, day: string, at: { x: number; y: number }, area: string | null) => void; onPerson: (id: string) => void }
const PersonRow = memo(function PersonRow({ x, k, said, days, cols, left, h, dayW, mine, near, states, badOf, areaIds, editing, today, hatch, onShift, onEmpty, onPerson }: RowIn) {
  const p = x.p, tall = h >= GRID.roomy, d = x.diff
  return <div data-person={p.id} data-testid="roster-person-row" data-staff-id={p.id} className="wg-row" style={{ display: 'flex', height: h, borderBottom: '1px solid ' + k.line, boxSizing: 'border-box' }}>
    <div style={{ position: 'sticky', left: 0, zIndex: 4, width: left, flexShrink: 0, display: 'flex', alignItems: 'center', background: k.paper, borderRight: '1px solid ' + k.line, boxSizing: 'border-box' }}>
      <button type="button" className="m-tap-ok" onClick={() => onPerson(p.id)} title={`${p.name}, ${p.job}`} style={{ ...plain, width: GRID.name, flexShrink: 0, height: '100%', display: 'flex', alignItems: 'center', gap: 6, padding: '0 6px 0 8px', boxSizing: 'border-box' }}>
        {/* With something to fix, the circle carries the count instead of the initials, so the name keeps its room. */}
        {x.bad > 0 ? <span title={`${x.bad} to fix`} style={{ minWidth: 18, height: 18, flexShrink: 0, borderRadius: 9, boxSizing: 'border-box', padding: '0 3px', background: k.stripes[0], color: '#1C2620', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>!{x.bad}<span style={hide}> to fix</span></span>
          : <span aria-hidden style={{ width: 18, height: 18, flexShrink: 0, borderRadius: 9, background: k.up, boxShadow: `inset 0 0 0 1.5px ${p.color || k.muted}`, color: k.text, fontSize: 8.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', letterSpacing: -.2 }}>{initials(p.name)}</span>}
        <span data-testid="roster-person-name" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5, fontWeight: 600, color: p.gone ? k.muted : k.text }}>{p.name}</span>
      </button>
      {cols.map(c => {
        const base: CSSProperties = { width: COLS[c].slim, flexShrink: 0, boxSizing: 'border-box', padding: '0 4px', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontVariantNumeric: 'tabular-nums', color: k.muted }
        if (c === 'hours') return <span key={c} data-testid="roster-col" data-col="hours" data-value={x.hours} title={COLS[c].help} style={{ ...base, textAlign: 'right', color: x.hours > 38 ? k.over : k.text, fontWeight: 600 }}>{x.cells.hours.replace(' h', '')}<span style={hide}> hours rostered</span></span>
        if (c === 'agreed') { const t = x.cells.agreed; return <span key={c} data-testid="roster-col" data-col="agreed" data-value={p.agreed ?? 'unknown'} title={t} style={{ ...base, textAlign: 'right' }}>{p.agreed !== null ? <>{t.replace(' h agreed', '')}<span style={hide}> hours agreed</span></> : t === 'not recorded' ? <><span aria-hidden>–</span><span style={hide}>agreed hours not recorded</span></> : t.replace(/^wants /, '').replace(/ hours?( a week)?$/, '').replace(' to ', '–')}</span> }
        if (c === 'diff') return <span key={c} data-testid="roster-col" data-col="diff" data-value={d ?? 'unknown'} title={d === null ? 'No agreed hours to compare with' : d === 0 ? 'On their hours' : `${Math.abs(d)} hours ${d > 0 ? 'over' : 'under'}`} style={{ ...base, textAlign: 'right', fontWeight: d ? 700 : 400, color: d === null || d === 0 ? k.muted : d > 0 ? k.over : k.under }}>{d === null ? <span aria-hidden>–</span> : <>{x.cells.diff}<span style={hide}>{d === 0 ? ' on their hours' : ` hours ${d > 0 ? 'over' : 'under'}`}</span></>}</span>
        if (c === 'phone' && /\d/.test(x.cells.phone)) return <a key={c} data-testid="roster-col" data-col="phone" href={`tel:${x.cells.phone}`} className="m-tap-ok" style={{ ...base, color: k.text }}>{x.cells.phone}</a>
        return <span key={c} data-testid="roster-col" data-col={c} data-value={c === 'shifts' ? x.count : undefined} title={`${COLS[c].label}: ${x.cells[c]}`} style={base}>{c === 'area' && !x.areas ? <span aria-hidden>–</span> : x.cells[c]}</span>
      })}
    </div>
    {days.map((day, i) => {
      const st = states[i], on = (mine.get(p.id + day) ?? []).filter(s => x.area === null || inArea(s, x.area)), other = near.get(p.id + day) ?? 0
      const bg = st.kind === 'leave' ? (st.asked ? k.paper : k.leave) : st.kind === 'cant' ? hatch : p.gone || !said ? k.paper : k.free
      const word = st.kind === 'free' ? (other ? 'Elsewhere' : '') : st.word, ink = st.kind === 'leave' ? k.leaveInk : k.text
      return <div key={day} data-testid="roster-cell" data-staff-id={p.id} data-day={day} data-availability={st.kind === 'cant' ? 'cannot' : st.kind === 'part' && st.word.startsWith('Not') ? 'part' : said && st.kind === 'free' ? 'can' : undefined} data-leave={st.kind === 'leave' ? (st.asked ? 'pending' : 'approved') : st.kind === 'part' && !st.word.startsWith('Not') ? (st.word.startsWith('Asked') ? 'pending' : 'approved') : undefined} className="wg-cell" title={st.kind === 'free' ? undefined : `${p.first}: ${st.word}`} style={{ position: 'relative', flex: `1 0 ${GRID.day}px`, minWidth: 0, display: 'flex', flexDirection: tall && on.length > 1 ? 'column' : 'row', gap: 2, padding: 2, boxSizing: 'border-box', borderLeft: '1px solid ' + k.line, background: bg, ...(st.kind === 'leave' && st.asked ? { boxShadow: `inset 0 0 0 1.5px ${k.warn}` } : {}), ...(day === today ? { borderLeft: `2px solid ${k.accent}` } : {}) }}>
        {on.map(s => <Chip key={s.id} s={s} k={k} tall={tall && on.length === 1} width={(dayW - 6) / (tall ? 1 : on.length)} stripe={stripeOf(s.area_id, areaIds, k)} bad={badOf.get(s.id) ?? NONE} lit={editing === s.id} extra={s.area_name || s.role || null} onTap={onShift} />)}
        {st.kind === 'leave' || (st.kind === 'part' && !st.word.startsWith('Not')) ? <span data-testid="roster-leave-bar" data-staff-id={p.id} data-day={day} data-status={st.word.startsWith('Asked') ? 'pending' : 'approved'} aria-label={`${p.name}, ${dayShort(day)}: ${st.word}`} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: st.kind === 'leave' ? '100%' : 4, background: st.kind === 'leave' ? undefined : k.leave, borderTop: st.kind === 'leave' ? undefined : `1px solid ${k.warn}`, pointerEvents: 'none' }} />
          : st.kind !== 'free' ? <span data-testid="roster-cant-work" data-staff-id={p.id} data-day={day} aria-label={`${p.name}, ${dayShort(day)}: ${st.kind === 'cant' ? 'can’t work this day' : 'can’t work ' + st.word.slice(4)}`} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: st.kind === 'cant' ? '100%' : 5, background: st.kind === 'cant' ? undefined : hatch, pointerEvents: 'none' }} /> : null}
        {!on.length && !p.gone && <button type="button" data-testid="roster-add" className="wg-add m-tap-ok" aria-label={`Add a shift for ${p.name}, ${dayShort(day)}${word ? `. ${word}` : ''}`} onClick={e => { const b = e.currentTarget.getBoundingClientRect(); onEmpty(p.id, day, { x: b.left + b.width / 2, y: b.top + b.height / 2 }, x.area) }} style={{ ...plain, position: 'relative', zIndex: 1, flex: 1, height: '100%', display: 'flex', alignItems: 'center', gap: 4, padding: '0 4px', fontSize: 11.5, color: ink, overflow: 'hidden', whiteSpace: 'nowrap' }}>
          {word && <span style={{ fontWeight: st.kind === 'leave' ? 700 : 500, background: st.kind === 'cant' ? k.offB : undefined, borderRadius: 3, padding: st.kind === 'cant' ? '0 3px' : 0 }}>{word}</span>}
          <span aria-hidden className="wg-plus" style={{ marginLeft: 'auto', fontSize: 15, fontWeight: 700, color: k.accent, lineHeight: 1 }}>+</span>
        </button>}
        {on.length > 0 && st.kind !== 'free' && <span style={{ position: 'absolute', right: 3, top: 1, zIndex: 2, fontSize: 9.5, fontWeight: 700, lineHeight: 1.2, background: st.kind === 'leave' ? k.leave : k.offB, color: ink, border: `1px solid ${k.warn}`, borderRadius: 3, padding: '0 3px', pointerEvents: 'none' }}>{st.kind === 'part' ? (st.word.startsWith('Not') ? 'Part off' : st.word.split(' ')[0]) : st.word}</span>}
      </div>
    })}
  </div>
})
const NONE: string[] = []

export default function WeekGrid({ data, days, rows, view, cols, onSort, shifts, breaches, editing, roomy, look, areas, foot, onShift, onEmpty, onPerson, onDay, onOpen, onAddOpen }: {
  data: DayLineData; days: string[]; rows: Row[]; view: View; /** The columns this person may see, in order. */ cols: Col[]; onSort: (k: SortBy) => void; shifts: ShiftEntry[]; breaches: RuleBreach[]; /** The shift on the panel. */ editing: string | null
  roomy: boolean; look: Look; areas: Array<{ id: string; name: string }>; /** Said under the last row, inside the scrolling box. */ foot?: ReactNode
  onShift: (id: string) => void; onEmpty: (staffId: string, day: string, at: { x: number; y: number }, area: string | null) => void; onPerson: (id: string) => void; onDay: (day: string) => void; onOpen: (id: string) => void; /** null = this person may not add an open shift. */ onAddOpen: (() => void) | null
}) {
  const k = LOOKS[look], h = roomy ? GRID.roomy : GRID.compact, left = leftWidth(cols), box = useRef<HTMLDivElement>(null), [room, setRoom] = useState(1100)
  useEffect(() => { const el = box.current; if (!el) return; const f = () => setRoom(el.clientWidth); f(); const o = new ResizeObserver(f); o.observe(el); return () => o.disconnect() }, [])
  const dayW = Math.max(GRID.day, (room - left) / days.length), hatch = hatchOf(k)
  const mine = useMemo(() => { const m = new Map<string, ShiftEntry[]>(); for (const s of shifts) { const key = s.staff_member_id + s.start_time.slice(0, 10), was = m.get(key); if (was) was.push(s); else m.set(key, [s]) } for (const v of m.values()) v.sort((a, b) => a.start_time.localeCompare(b.start_time)); return m }, [shifts])
  const near = useMemo(() => { const m = new Map<string, number>(); for (const s of data.check.near) { const key = s.staff_member_id + s.start_time.slice(0, 10); m.set(key, (m.get(key) ?? 0) + 1) } return m }, [data.check.near])
  const badOf = useMemo(() => { const m = new Map<string, string[]>(); for (const b of breaches) if (b.shift_id) m.set(b.shift_id, [...(m.get(b.shift_id) ?? []), b.text]); return m }, [breaches])
  const areaIds = useMemo(() => areas.map(a => a.id), [areas]), said = useMemo(() => new Set(data.check.unavailable.map(r => r.staff_member_id)), [data.check.unavailable])
  // A person's seven days change only when leave or availability does, so they are worked out once and the row is left alone while shifts are edited.
  const states = useMemo(() => new Map(rows.map(x => [x.p.id, days.map(d => cellState(x.p.id, d, data.away, data.check.unavailable))])), [rows, days, data.away, data.check.unavailable])
  // The shift on the panel is brought into sight, once.
  useEffect(() => { if (!editing || !box.current) return; const el = box.current.querySelector<HTMLElement>(`[data-shift="${CSS.escape(editing)}"]`), c = box.current.getBoundingClientRect(); if (!el) return; const b = el.getBoundingClientRect(); if (b.left < c.left + left + 6 || b.right > c.right - 6) box.current.scrollBy({ left: b.left - c.left - left - 20 }); if (b.top < c.top + GRID.head + 4 || b.bottom > c.bottom - 4) box.current.scrollBy({ top: b.top - c.top - c.height / 2 }) }, [editing, left])
  const open = data.open.filter(o => days.includes(o.start.slice(0, 10)))
  const headCell: CSSProperties = { ...plain, height: '100%', boxSizing: 'border-box', padding: '0 4px', fontSize: 11.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
  return <div ref={box} data-testid="roster-grid" data-view={view.group === 'area' ? 'area' : 'person'} data-from={days[0]} data-to={days[days.length - 1]} data-line-box data-week-grid data-look={look} tabIndex={0} aria-label="The week by person. Scroll to see more people or days." style={{ flex: 1, minHeight: 0, height: '100%', overflow: 'auto', position: 'relative', background: k.paper, color: k.text, overscrollBehavior: 'contain', fontSize: 12 }}>
    <style>{'.wg-plus{opacity:0}.wg-add:hover .wg-plus,.wg-add:focus-visible .wg-plus{opacity:1}.wg-add:hover{box-shadow:inset 0 0 0 1.5px currentColor;border-radius:4px}.wg-chip:hover{filter:brightness(1.12)}.wg-chip:focus-visible,.wg-add:focus-visible{outline:2px solid currentColor;outline-offset:-2px}@media (hover:none){.wg-plus{opacity:.75}}'}</style>
    <div style={{ minWidth: left + GRID.day * days.length }}>
      <div data-day-row style={{ display: 'flex', position: 'sticky', top: 0, zIndex: 10, height: GRID.head, background: k.up, borderBottom: '1px solid ' + k.line, boxSizing: 'border-box' }}>
        <div style={{ position: 'sticky', left: 0, zIndex: 11, width: left, flexShrink: 0, display: 'flex', background: k.up, borderRight: '1px solid ' + k.line, boxSizing: 'border-box' }}>
          {(['name', ...cols] as SortBy[]).map(c => { const on = view.sort === c, col = c === 'name' ? null : COLS[c as Col], label = col ? col.short ?? col.label : `${rows.length} ${rows.length === 1 ? 'person' : 'people'}`, say = col ? col.say ?? col.label.toLowerCase() : 'name'
            return <button key={c} type="button" data-testid="roster-sort" data-col={c} data-dir={on ? (view.down ? 'down' : 'up') : undefined} className="m-tap-ok" onClick={() => onSort(c)} aria-label={`Sort by ${say}`} aria-pressed={on} title={col ? `${col.help}. Click to sort.` : 'Click to sort by name'} style={{ ...headCell, width: col ? col.slim : GRID.name, flexShrink: 0, paddingLeft: col ? 4 : 8, textAlign: col && ['hours', 'agreed', 'diff'].includes(c) ? 'right' : 'left', fontWeight: on ? 700 : 500, color: on ? k.text : k.muted }}>{label}{on ? (view.down ? ' ↓' : ' ↑') : ''}</button> })}
        </div>
        {days.map(d => { const hol = holidayOf(data.needs.find(n => n.date === d)), now = d === data.today
          return <button key={d} type="button" data-testid="roster-day-heading" data-day={d} data-holiday={hol ?? undefined} className="m-tap-ok" onClick={() => onDay(d)} aria-label={`Open ${dayShort(d)}${now ? ', today' : ''}${hol ? `, ${hol}` : ''}`} title={`${dayName(d)}${hol ? `, ${hol}` : ''}. Click to open the day.`} style={{ ...headCell, flex: `1 0 ${GRID.day}px`, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6, padding: '0 6px', borderLeft: now ? `2px solid ${k.accent}` : '1px solid ' + k.line, fontSize: 12.5, fontWeight: now ? 700 : 600, color: k.text, boxShadow: now ? `inset 0 -3px 0 ${k.accent}` : undefined }}>
            <span style={now ? { background: k.accent, color: k.paper, borderRadius: 3, padding: '1px 5px', flexShrink: 0 } : { flexShrink: 0 }}>{dayName(d).slice(0, 3)} {Number(d.slice(8, 10))}</span>{now && !hol && <span style={{ fontSize: 11, fontWeight: 700, color: k.accent }}>Today</span>}{hol && <span style={{ fontSize: 11, fontWeight: 600, color: k.warnInk, overflow: 'hidden', textOverflow: 'ellipsis' }}>{hol}{now ? ', today' : ''}</span>}
          </button> })}
      </div>
      <div data-open-row data-testid="roster-open-row" style={{ display: 'flex', height: h, borderBottom: '1px solid ' + k.line, boxSizing: 'border-box' }}>
        <div style={{ position: 'sticky', left: 0, zIndex: 4, width: left, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6, padding: '0 8px', background: k.paper, borderRight: '1px solid ' + k.line, boxSizing: 'border-box', fontSize: 12.5, fontWeight: 700, color: k.open, boxShadow: `inset 3px 0 0 ${k.warn}` }}>Open shifts<span style={{ fontWeight: 600, color: k.muted }}>{open.length}</span></div>
        {days.map(d => { const on = open.filter(o => o.start.slice(0, 10) === d)
          return <div key={d} data-testid="roster-cell" data-staff-id="open" data-day={d} style={{ flex: `1 0 ${GRID.day}px`, minWidth: 0, display: 'flex', gap: 2, padding: 2, boxSizing: 'border-box', borderLeft: d === data.today ? `2px solid ${k.accent}` : '1px solid ' + k.line }}>
            {on.map(o => { const t = { start_time: o.start, end_time: o.end }, w = chipWords(t, (dayW - 6) / on.length - 46, o.role)
              return <button key={o.id} type="button" className="wg-chip m-tap-ok" data-testid="shift-chip" data-shift-id={o.id} data-staff-id="open" data-day={d} data-start={o.start.slice(11, 16)} data-end={o.end.slice(11, 16)} data-open-shift={o.id} onClick={() => onOpen(o.id)} aria-label={`Open shift, ${dayName(d)}, ${timesOf(t)}${o.role ? `, ${o.role}` : ''}${o.asked ? `, ${o.asked} asked for it` : ', nobody has asked yet'}`} title={`Open shift, ${timesOf(t)}${o.asked ? `, ${o.asked} asked for it` : ''}`} style={{ ...plain, flex: '1 1 0', minWidth: 0, height: '100%', boxSizing: 'border-box', borderRadius: 5, border: `1.5px dashed ${k.warn}`, background: k.paper, color: k.open, display: 'flex', alignItems: 'center', gap: 4, padding: '0 5px', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden' }}><b style={{ fontVariantNumeric: 'tabular-nums' }}>{w.time}</b><span style={{ fontSize: 10.5, fontWeight: 700, border: `1px solid ${k.warn}`, borderRadius: 3, padding: '0 3px' }}>Open</span>{o.asked > 0 && <span style={{ fontSize: 11 }}>{o.asked} asked</span>}</button> })}
            {!on.length && onAddOpen && <button type="button" data-testid="roster-add" className="wg-add m-tap-ok" aria-label={`Add an open shift, ${dayShort(d)}`} onClick={onAddOpen} style={{ ...plain, flex: 1, height: '100%', display: 'flex', alignItems: 'center', padding: '0 4px', color: k.open }}><span aria-hidden className="wg-plus" style={{ marginLeft: 'auto', fontSize: 15, fontWeight: 700, lineHeight: 1 }}>+</span></button>}
          </div> })}
      </div>
      {rows.map(x => <div key={x.key}>
        {x.heading && <div style={{ background: k.up, borderBottom: '1px solid ' + k.line, height: 22, display: 'flex', alignItems: 'center' }}><b style={{ position: 'sticky', left: 0, padding: '0 8px', fontSize: 12 }}>{x.heading}</b></div>}
        <PersonRow x={x} k={k} said={said.has(x.p.id)} days={days} cols={cols} left={left} h={h} dayW={dayW} mine={mine} near={near} states={states.get(x.p.id)!} badOf={badOf} areaIds={areaIds} editing={editing} today={data.today} hatch={hatch} onShift={onShift} onEmpty={onEmpty} onPerson={onPerson} />
      </div>)}
      {!rows.length && <p style={{ position: 'sticky', left: 0, width: room - 24, fontSize: 14, padding: '10px 12px', margin: 0 }}>{data.people.length ? 'Nobody fits what you picked. Clear the search or the filter in the tool row.' : <>Nobody is on your team yet. <a href="/dashboard/staff" style={{ color: 'inherit' }}>Add your staff first.</a></>}</p>}
      {foot && <div style={{ position: 'sticky', left: 0, width: Math.max(200, room - 24), padding: '6px 12px', fontSize: 13 }}>{foot}</div>}
    </div>
  </div>
}
