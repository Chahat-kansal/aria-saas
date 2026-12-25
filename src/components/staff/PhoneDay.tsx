'use client'
/**
 * TEAM-7 — the day on a phone: everyone as a list, those on first, each with their time in words and a slim bar on the shop's hours. Tap the bar to
 * change the shift, press and hold for the menu, tap "+" to add, tap the small phone for who can come. Swipe sideways for the next day.
 */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointer } from 'react'
import { clock, dayName, dayShort, hoursShown, minuteOf, timesOf } from '@/lib/staff/dayline'
import type { DayLineData } from '@/lib/staff/dayline-load'
import { holdPress } from '@/lib/staff/hold'
import type { ShiftEntry } from '@/lib/staff/roster'
import { barWords, cellState, chipTimes, holidayOf, RULE_WORD, wordWidth } from '@/lib/staff/schedule-grid'
import { hatchOf, LOOKS, stripeOf, type Look } from '@/lib/staff/schedule-look'
import { inArea, type Row } from '@/lib/staff/schedule-rows'
import { place } from './dayline-bits'
import { bare, hide } from './grid-bits'
import type { RuleBreach } from './RosterRuleCheck'
import { PhoneMark, type MenuFor, type Spot2 } from './WeekGrid'

export default function PhoneDay({ data, day, days, rows, shifts, breaches, look, areas, editing, onDay, onShift, onCover, onEmpty, onPerson, onOpen, onMenu }: {
  data: DayLineData; day: string; days: string[]; rows: Row[]; shifts: ShiftEntry[]; breaches: RuleBreach[]; look: Look; areas: Array<{ id: string; name: string }>; editing: string | null
  onDay: (d: string) => void; onShift: (id: string) => void; onCover: ((id: string) => void) | null; onEmpty: (staffId: string, day: string, at: Spot2, area: string | null) => void; onPerson: (id: string) => void; onOpen: (id: string) => void; onMenu: (m: MenuFor, at: Spot2) => void
}) {
  const k = LOOKS[look], r = hoursShown([day], shifts, data.needs), areaIds = areas.map(a => a.id), open = data.open.filter(o => o.start.slice(0, 10) === day), said = new Set(data.check.unavailable.map(x => x.staff_member_id)), hol = holidayOf(data.needs.find(n => n.date === day))
  const from = useRef({ x: 0, y: 0 }), held = useRef(false), onOf = (x: Row) => shifts.filter(s => s.staff_member_id === x.p.id && s.start_time.slice(0, 10) === day && (x.area === null || inArea(s, x.area))).sort((a, b) => a.start_time.localeCompare(b.start_time))
  // How long a bar's track is, and how wide its words are in the font on screen, so words never run off a bar. Read again when the font lands or the phone is turned.
  const root = useRef<HTMLDivElement>(null), [fit, setFit] = useState<{ track: number; size: (t: string) => number }>({ track: 322, size: t => wordWidth(t, 13) })
  useEffect(() => {
    const el = root.current; if (!el) return
    let live = true
    const f = () => { const c = document.createElement('canvas').getContext('2d'); if (!live) return; if (c) c.font = `700 13px ${getComputedStyle(el).fontFamily}`; setFit({ track: el.clientWidth - 62, size: t => (c ? Math.ceil(c.measureText(t).width) : wordWidth(t, 13)) }) }
    f(); void document.fonts?.ready.then(f); const o = new ResizeObserver(f); o.observe(el)
    return () => { live = false; o.disconnect() }
  }, [])
  // Whoever is on comes first, in the order picked; everyone else after, unless the list is in bands.
  const list = rows.some(x => x.heading) ? rows : [...rows.filter(x => onOf(x).length), ...rows.filter(x => !onOf(x).length)], working = new Set(list.filter(x => onOf(x).some(s => !s.absent)).map(x => x.p.id)).size
  const press = (m: MenuFor) => (e: RPointer<HTMLElement>) => { held.current = false; const x = e.clientX, y = e.clientY; holdPress({ x, y, at: e.timeStamp }, () => { held.current = true; try { navigator.vibrate?.(12) } catch { /* no buzz */ } onMenu(m, { x, y }) }) }
  const tap = (f: () => void) => () => { if (held.current) { held.current = false; return } f() }
  const every = Math.max(3, Math.ceil((r.to - r.from) / 5)), marks = Array.from({ length: r.to - r.from }, (_, i) => r.from + i).filter(h => (h - r.from) % every === 0), row: CSSProperties = { display: 'flex', alignItems: 'center', borderBottom: '1px solid ' + k.line, height: 54, boxSizing: 'border-box', paddingLeft: 10 }
  return <div ref={root} data-testid="roster-grid" data-view="day" data-from={day} data-to={day} data-look={look} style={{ background: k.paper, color: k.text, paddingBottom: 84, userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none', touchAction: 'pan-y' } as CSSProperties} onContextMenu={e => e.preventDefault()}
    onTouchStart={e => { from.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }} onTouchEnd={e => { const dx = e.changedTouches[0].clientX - from.current.x, dy = e.changedTouches[0].clientY - from.current.y, to = days[days.indexOf(day) + (dx < 0 ? 1 : -1)]; if (to && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) onDay(to) }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 30, padding: '0 10px', background: k.up, borderBottom: '1px solid ' + k.line, fontSize: 13.5 }}><b>{dayName(day)}{day === data.today ? ', today' : ''}</b>{hol && <span style={{ color: k.warnInk, fontWeight: 600 }}>{hol}</span>}<span style={{ marginLeft: 'auto', color: k.muted }}>{working} on</span></div>
    {open.map(o => { const t = { start_time: o.start, end_time: o.end }; return <button key={o.id} type="button" data-testid="shift-chip" data-shift-id={o.id} data-staff-id="open" data-day={day} data-start={o.start.slice(11, 16)} data-end={o.end.slice(11, 16)} className="m-tap-ok" onClick={() => onOpen(o.id)} style={{ ...bare, display: 'flex', width: '100%', boxSizing: 'border-box', alignItems: 'center', gap: 8, height: 44, padding: '0 10px', borderBottom: '1px solid ' + k.line, color: k.open, fontSize: 14, boxShadow: `inset 3px 0 0 ${k.warn}` }}><b>Open shift</b><span>{timesOf(t)}{o.role ? `, ${o.role}` : ''}</span>{o.asked > 0 && <span style={{ marginLeft: 'auto' }}>{o.asked} asked</span>}</button> })}
    {list.map(x => { const p = x.p, on = onOf(x), st = cellState(p.id, day, data.away, data.check.unavailable), word = [st.leave?.word, st.cant?.word].filter(Boolean).join(', ')
      return <div key={x.key}>
        {x.heading && <h3 style={{ margin: 0, padding: '4px 10px', fontSize: 13.5, background: k.up, borderBottom: '1px solid ' + k.line }}>{x.heading}</h3>}
        <div data-person={p.id} data-testid="roster-person-row" data-staff-id={p.id} style={{ ...row, height: 54 + Math.max(0, on.length - 1) * 26 }}>
          <div data-testid="roster-cell" data-staff-id={p.id} data-day={day} data-availability={st.cant ? (st.cant.whole ? 'cannot' : 'part') : said.has(p.id) ? 'can' : undefined} data-leave={st.leave ? (st.leave.asked ? 'pending' : 'approved') : undefined} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', height: '100%' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <button type="button" data-testid="roster-person-name" className="m-tap-ok" onPointerDown={press({ k: 'person', id: p.id })} onClick={tap(() => onPerson(p.id))} style={{ ...bare, display: 'flex', alignItems: 'center', gap: 6, width: on.length && onCover ? 'calc(100% - 44px)' : '100%', height: 24 }}><b style={{ fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</b>{x.bad > 0 && <span style={{ flexShrink: 0, background: k.stripes[0], color: '#1C2620', borderRadius: 8, padding: '0 5px', fontSize: 11.5, fontWeight: 700 }}>{x.bad} to fix</span>}
                <span style={{ marginLeft: 'auto', flexShrink: 0, paddingRight: 8, fontSize: 13, color: k.muted, fontVariantNumeric: 'tabular-nums' }}>{x.cells.hours}{x.p.agreed !== null ? ` of ${x.cells.agreed.replace(' h agreed', '')}` : ''}</span></button>
              {on.map(s => { const a = minuteOf(day, s.start_time), z = minuteOf(day, s.end_time), bad = breaches.filter(b => b.shift_id === s.id), stripe = stripeOf(s.area_id, areaIds, k), gone = !!s.absent
                const track = onCover ? fit.track : fit.track + 44, spot = place(a, z, r), left = parseFloat(spot.left) / 100 * track, width = Math.max(12, parseFloat(spot.width) / 100 * track)
                const say = barWords({ left, width, track, size: fit.size, time: (gone ? 'Absent' : s.declined_at ? 'Can’t do it' : timesOf(s)) + (s.locked ? ' Locked' : ''), short: gone ? 'Absent' : s.declined_at ? 'Can’t' : chipTimes(s)[1], more: bad.length ? ` · ${RULE_WORD[bad[0].kind] ?? 'Check'}` : '' })
                return <div key={s.id} data-testid="shift-chip" data-shift={s.id} data-shift-id={s.id} data-staff-id={p.id} data-day={day} data-start={s.start_time.slice(11, 16)} data-end={s.end_time.slice(11, 16)} data-locked={s.locked ? 'true' : undefined} data-alerts={bad.length} style={{ display: 'flex', height: 26 }}><button type="button" className="m-tap-ok" aria-label={`${p.name}, ${timesOf(s)}${s.area_name ? ', ' + s.area_name : ''}${s.locked ? ', locked' : ''}${gone ? ', absent' : ''}`} onPointerDown={press({ k: 'shift', id: s.id })} onClick={tap(() => onShift(s.id))} style={{ ...bare, display: 'block', flex: 1, minWidth: 0, height: 26 }}>
                  <span style={{ position: 'relative', display: 'block', height: 22, marginRight: 8, background: st.cant?.whole ? hatchOf(k) : said.has(p.id) ? k.free : k.up, borderRadius: 5 }}>
                    <span style={{ position: 'absolute', top: 0, bottom: 0, ...place(a, z, r), minWidth: 12, borderRadius: 5, background: gone ? k.paper : k.shift, border: gone ? `1.5px dashed ${k.warn}` : bad.length ? `2px solid ${k.stripes[0]}` : `1px solid ${k.edge}`, boxSizing: 'border-box', boxShadow: editing === s.id ? `0 0 0 2px ${k.ring}` : undefined }}>{stripe && <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: stripe }} />}</span>
                    {/* The words sit on the bar when all of them fit, beside it when they do not. */}
                    <b style={{ position: 'absolute', top: 0, lineHeight: '22px', fontSize: 13, whiteSpace: 'nowrap', ...(say.at === 'on' ? { left: left + 9, color: gone ? k.text : '#fff' } : say.at === 'before' ? { right: track - left + 5, color: k.text } : { left: left + width + 5, color: k.text }) }}>{say.text}</b>
                  </span>
                  </button>{bad.map((b, i) => <span key={i} data-testid="shift-alert" data-shift-id={s.id} data-rule={b.kind} style={hide}>{b.text}</span>)}
                  {onCover && <button type="button" data-testid="shift-cover-button" className="m-tap-ok" aria-label={`Who can come instead of ${p.name}, ${timesOf(s)}`} onClick={() => onCover(s.id)} style={{ ...bare, width: 44, height: on.length > 1 ? 26 : 44, marginTop: on.length > 1 ? 0 : -20, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: k.accent }}><span style={{ transform: 'scale(1.6)', display: 'flex' }}><PhoneMark /></span></button>}
                </div> })}
              {!on.length && <span data-testid={st.leave ? 'roster-leave-bar' : st.cant ? 'roster-cant-work' : undefined} data-staff-id={p.id} data-day={day} data-status={st.leave ? (st.leave.asked ? 'pending' : 'approved') : undefined} style={{ display: 'block', height: 22, lineHeight: '22px', marginRight: 8, borderRadius: 5, padding: '0 8px', fontSize: 13, background: st.leave ? k.leave : st.cant?.whole ? hatchOf(k) : said.has(p.id) ? k.free : k.up, color: st.leave ? k.leaveInk : st.cant ? k.text : k.muted, fontWeight: st.leave ? 700 : 400 }}>{word || (p.gone ? 'Not on your team now' : 'Not on')}</span>}
            </div>
            {!on.length && !p.gone && <button type="button" data-testid="roster-add" className="m-tap-ok" aria-label={`Add a shift for ${p.name}, ${dayShort(day)}`} onPointerDown={press({ k: 'empty', staff: p.id, day, area: x.area })} onClick={e => { const b = e.currentTarget.getBoundingClientRect(); tap(() => onEmpty(p.id, day, { x: b.left, y: b.top + 20 }, x.area))() }} style={{ ...bare, width: 44, height: 44, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, fontWeight: 600, color: k.accent }}>+</button>}
          </div>
        </div>
      </div> })}
    {!rows.length && <p style={{ padding: 12, fontSize: 15 }}>{data.people.length ? 'Nobody fits what you picked.' : <>Nobody is on your team yet. <a href="/dashboard/staff" style={{ color: 'inherit' }}>Add your staff first.</a></>}</p>}
    <div aria-hidden style={{ position: 'relative', height: 20, margin: '2px 52px 0 10px', fontSize: 12, color: k.muted }}>{marks.map(h => <span key={h} style={{ position: 'absolute', left: place(h * 60, h * 60, r).left, whiteSpace: 'nowrap' }}>{clock(h * 60)}</span>)}</div>
  </div>
}
