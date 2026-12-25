'use client'
/**
 * TEAM-5 — the one schedule. There were three views of the same week (a grid by person, a list by area and Day line), each able to do things the
 * others could not. This is one: a row for each person, at a day, a week or four weeks, with the columns, groups and people the owner picks.
 * Every change is an edit to the page's own draft, saved and published with its own buttons.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { addDays, at as atMinute, dayName, dayShort, freeCheck, hourCells, hoursShown, minuteOf, shortStretches, timesOf, weekHours } from '@/lib/staff/dayline'
import { stripCounts } from '@/lib/staff/schedule-grid'
import type { Look } from '@/lib/staff/schedule-look'
import { mealMinutesNeeded } from '@/lib/staff/award-rules'
import { clickSpan, freeAround, newLine, toShift, usualBreak, usualLength, usualShifts, type Usual } from '@/lib/staff/shift-line'
import { whyNotFree } from '@/lib/staff/who-is-free'
import type { DayLineData, SpanData } from '@/lib/staff/dayline-load'
import type { ShiftEntry } from '@/lib/staff/roster'
import { COLS, emptyAreaDays, EVERYONE, offTheList, readView, scheduleRows, VIEW, type Col, type Pick3, type SortBy, type View, type Zoom } from '@/lib/staff/schedule-rows'
import { useRead } from '@/lib/query/use-read'
import { priceOf } from './DayLineSheets'
import QuickAdd, { type Spot } from './QuickAdd'
import ShiftPanel from './ShiftPanel'
import ScheduleSheets, { type OpenSheet } from './ScheduleSheets'
import type { RosterTools } from './ShiftTools'
import DayLine, { WIDE } from './DayLine'
import { L, plain } from './dayline-bits'
import { btn } from './hr-ui'
import { CoverSheet, OpenShiftSheet, OwnerSheet } from './NeedsYou'
import RosterBar, { type BarBase, type Mode } from './RosterBar'
import RosterStrip, { type DrawerTab, type Only } from './RosterStrip'
import WeekGrid from './WeekGrid'
import type { RuleBreach } from './RosterRuleCheck'
import WeeksView, { type WeeksShift } from './WeeksView'

const KEY = 'aria.schedule', LAST = 'aria.lastShift', ZOOMS: Array<[Zoom, string]> = [['day', 'Day'], ['week', 'Week'], ['weeks', '4 weeks']], URL = '/api/staff/roster/dayline'
const pickStyle = { width: '100%', minHeight: 48, marginTop: 4, fontSize: 16, borderRadius: 10, background: L.up, color: L.text, border: '1px solid ' + L.line, padding: '0 10px' } as const
export default function Schedule({ data, week, days, site, venue, shifts, breaches, tools, areas, published, templates, past, bar, drawer, ask, money, slot, look, roomy, onChange, onPatch, onReload, onWeek, onSaid }: {
  /** TEAM-7 — the page's half of the tool row, the cards for the drawer, the week's totals, and the Aria draft panel that drops under the tool row. */ bar: BarBase; drawer: DrawerTab[]; ask?: { tab: string; n: number } | null; money: { hours: number | null; wages: string | null }; slot?: ReactNode; look: Look; /** 44px rows instead of 26px. */ roomy: boolean
  data: DayLineData; week: string; days: string[]; site: string | null; venue: string; shifts: ShiftEntry[]; breaches: RuleBreach[]; tools: RosterTools; areas: Array<{ id: string; name: string }>; published: boolean; /** Shifts in the shop's saved templates, for the usual ones. */ templates: ShiftEntry[]; past: { undo: (() => void) | null; redo: (() => void) | null }
  onChange: (next: ShiftEntry[], said?: string) => void; /** The same shift with a cost worked out later. Not an edit, so not a step to undo. */ onPatch: (id: string, patch: Partial<ShiftEntry>) => void; onReload: (what: 'wants' | 'roster') => void
  /** Open another week. The page asks first when there are changes that are not saved; false = they stayed. */ onWeek: (monday: string) => boolean; onSaid: (words: string) => void
}) {
  const [on, setOn] = useState<OpenSheet | null>(null), [edit, setEdit] = useState<{ id: string; who?: boolean; /** Just put down. */ fresh?: boolean } | null>(null), [live, setLive] = useState<ShiftEntry | null>(null), [spot, setSpot] = useState<(Spot & { area: string | null }) | null>(null), [last, setLast] = useState<Usual | null>(null), [wide, setWide] = useState(true), [zoom, setZoom] = useState<Zoom>('week'), [view, setView] = useState<View>(VIEW), [pick, setPick] = useState<Pick3>(EVERYONE), [sheet, setSheet] = useState<'view' | 'open' | null>(null), [find, setFind] = useState(''), [only, setOnly] = useState<Only>(null), [openId, setOpenId] = useState<string | null>(null)
  const [day, setDay] = useState(days.includes(data.today) ? data.today : days[0]), [ready, setReady] = useState(false)
  useEffect(() => {
    const m = window.matchMedia(`(min-width:${WIDE}px)`), f = () => setWide(m.matches); f(); m.addEventListener('change', f)
    let kept: { zoom?: Zoom; view?: unknown } = {}, old: string | null = null
    try { kept = JSON.parse(localStorage.getItem(KEY) ?? '{}'); old = localStorage.getItem('aria.roster.view') } catch { /* the usual view */ }
    // The first time: whoever liked Day line on a big screen keeps its wide hours; whoever liked the grid gets the week.
    setZoom(ZOOMS.some(([z]) => z === kept.zoom) ? kept.zoom! : m.matches ? 'week' : old === 'grid' ? 'week' : 'day')
    setView(kept.view ? readView(kept.view) : { ...VIEW, close: m.matches && old === 'line' }); setReady(true)
    return () => m.removeEventListener('change', f)
  }, [])
  const keep = (z: Zoom, v: View) => { setZoom(z); setView(v); try { localStorage.setItem(KEY, JSON.stringify({ zoom: z, view: v })) } catch { /* not kept */ } }, change = (v: Partial<View>) => keep(zoom, { ...view, ...v })
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new week moves the day; anything else leaves it where the owner put it
  useEffect(() => { setOn(null); setEdit(null); setSpot(null); setDay(d => (d >= week && d <= addDays(week, 6) ? d : data.today >= week && data.today <= addDays(week, 6) ? data.today : week)) }, [week, data.today])

  const until = addDays(week, 27), span = useRead<SpanData>(zoom === 'weeks' ? `${URL}?week_start=${week}&to=${until}${site ? `&outlet_id=${site}` : ''}` : null, { what: 'the four weeks', quiet: true })
  const phones = useRead<{ phones: Record<string, string> }>(data.owner && view.cols.includes('phone') ? `${URL}?phones=1` : null, { what: 'phone numbers', quiet: true }).data?.phones
  const cols = view.cols.filter(c => (c !== 'phone' || data.owner) && (c !== 'cost' || data.pay))
  // This week is the one on screen, edits and all; the other three are as they were saved.
  const all = useMemo<WeeksShift[]>(() => (zoom === 'weeks' ? [...shifts, ...(span.data?.shifts ?? []).filter(s => s.start_time.slice(0, 10) > addDays(week, 6) || (s.elsewhere && !shifts.some(x => x.id === s.id))).map(s => ({ ...s, absent: s.absent || undefined }))] : shifts), [zoom, shifts, span.data, week])
  const shown = useMemo(() => (zoom === 'weeks' ? Array.from({ length: 28 }, (_, i) => addDays(week, i)) : zoom === 'day' || (!wide && zoom !== 'week') ? [day] : days), [zoom, wide, week, day, days])
  const people = useMemo(() => [...data.people, ...offTheList(data.people, all)], [data, all])
  const bad = useMemo(() => { const n = new Map<string, number>(); for (const b of breaches) if (b.staff_member_id) n.set(b.staff_member_id, (n.get(b.staff_member_id) ?? 0) + 1); return n }, [breaches])
  const { rows: allRows, hidden: hid } = useMemo(() => scheduleRows({ people, week, shifts: all, near: data.check.near, shown, view: { ...view, cols }, pick, areas, phones, pay: data.pay, bad: id => bad.get(id) ?? 0 }), [people, week, all, data, shown, view, pick, areas, phones, bad]) // eslint-disable-line react-hooks/exhaustive-deps -- cols follows view and data
  // TEAM-7 — the search box and the strip's Problems and Leave buttons narrow the rows already worked out; they never change the sums on them.
  const rows = useMemo(() => { const q = find.trim().toLowerCase(), end = addDays(week, 6); return allRows.filter(r => (!q || r.p.name.toLowerCase().includes(q)) && (only !== 'bad' || r.bad > 0) && (only !== 'leave' || data.away.some(a => a.staff_id === r.p.id && !a.asked && a.from <= end && a.to >= week))) }, [allRows, find, only, data.away, week])
  const hidden = hid + new Set(allRows.map(r => r.p.id)).size - new Set(rows.map(r => r.p.id)).size
  const short = useMemo(() => { const r = hoursShown(days, shifts, data.needs); return days.map(d => ({ d, n: shortStretches(hourCells(d, r.from, r.to, shifts, data.needs.find(x => x.date === d))).length })) }, [days, shifts, data.needs])
  const counts = useMemo(() => stripCounts({ week, shifts, open: data.open, away: data.away, breaches, shortStretches: short.reduce((t, x) => t + x.n, 0), published: bar.status.published, waiting: bar.status.waiting, dirty: bar.status.dirty }), [week, shifts, data.open, data.away, breaches, short, bar.status.published, bar.status.waiting, bar.status.dirty])
  const known = useMemo(() => { const m = new Map(areas.map(a => [a.id, a.name])); for (const s of all) if (s.area_id && !m.has(s.area_id)) m.set(s.area_id, s.area_name ?? 'Another area'); return [...m].map(([id, name]) => ({ id, name })) }, [areas, all])
  const empty = view.group === 'area' && zoom !== 'weeks' ? emptyAreaDays(known.filter(a => !pick.area || a.id === pick.area), shown, shifts) : []
  const jobs = [...new Set(data.people.map(p => p.job))].sort(), filters = [pick.area && (known.find(a => a.id === pick.area)?.name ?? 'One area'), pick.job, pick.person && people.find(p => p.id === pick.person)?.name, find.trim() && `“${find.trim()}”`, only === 'bad' && 'people with a problem', only === 'leave' && 'people on leave'].filter(Boolean) as string[]
  const lined = { ...data, people }
  const go = (d: string) => { const m = addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7)); if (m !== week && !onWeek(m)) return; setDay(d); keep('day', view) }
  const sort = (k: SortBy) => change(view.sort === k ? { down: !view.down } : { sort: k, down: false })
  // ── The shift on the panel, and putting new ones down ──
  const editing = edit ? shifts.find(s => s.id === edit.id) ?? null : null, close = useCallback(() => { setEdit(null); setLive(null) }, [])
  useEffect(() => { if (edit && !shifts.some(s => s.id === edit.id)) close() }, [edit, shifts, close])   // undone, or taken off
  // On a phone the sheet covers the lower part, so the shift is brought up above it, in every view.
  const shownId = editing?.id
  useEffect(() => {
    if (!shownId || wide) return
    const t = setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[aria-label="Schedule"] [data-shift="${CSS.escape(shownId)}"]`); if (!el) return
      const b = el.getBoundingClientRect(), room = window.innerHeight * .38; if (b.bottom < room - 6 && b.top > 76) return
      let s: HTMLElement | null = el.parentElement; while (s && !(s.scrollHeight > s.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(s).overflowY) && s.clientHeight > window.innerHeight * .6)) s = s.parentElement
      const by = { top: b.bottom - room + 22 }; if (s) s.scrollBy(by); else window.scrollBy(by)
    }, 30)
    return () => clearTimeout(t)
  }, [shownId, wide])
  const usual = useMemo(() => { const all = usualShifts([...shifts, ...templates], 5); return last ? [last, ...all.filter(u => u.start !== last.start || u.end !== last.end)].slice(0, 5) : all }, [shifts, templates, last])
  useEffect(() => { try { const u = JSON.parse(localStorage.getItem(LAST) ?? 'null') as Usual | null; if (u && /^\d\d:\d\d$/.test(u.start) && /^\d\d:\d\d$/.test(u.end)) setLast({ start: u.start, end: u.end, break_minutes: Number(u.break_minutes) || 0, times: 1 }) } catch { /* none kept */ } }, [])
  const tick = useRef(0), settle = (xs: ShiftEntry[]) => { if (!data.pay) return; const mine = ++tick.current; for (const x of xs) setTimeout(() => { if (xs.length > 1 || mine === tick.current) void priceOf(x, x).then(c => { if (c && c.now !== null) onPatch(x.id, { cost_cents: c.now }) }) }, 260) }
  const award = (h: number) => mealMinutesNeeded([], h)
  /** On the draft at once. Undo takes it back. */
  const put = (staffId: string, d: string, from: number, to: number, brk: number, area: string | null, open: boolean) => {
    const p = data.people.find(x => x.id === staffId); if (!p) return
    const a = known.find(x => x.id === (area || pick.area)), l = newLine(d, from, to, brk), s = toShift({ ...l, parts: l.parts.map(x => (x.kind === 'work' ? { ...x, area_id: a?.id ?? null, area_name: a?.name ?? null } : x)) }, { id: crypto.randomUUID(), staff_member_id: p.id, staff_name: p.name, staff_color: p.color || '#7FB897', outlet_id: site, area_id: null, area_name: null, role: p.job === 'No job set' ? null : p.job, start_time: `${d}T00:00:00`, end_time: `${d}T01:00:00`, break_minutes: 0, hours: 0, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' })
    onChange([...shifts, s], `${p.first}, ${dayName(d)}, ${timesOf(s)}.`); settle([s]); setSpot(null)
    const u: Usual = { start: s.start_time.slice(11, 16), end: s.end_time.slice(11, 16), break_minutes: s.break_minutes, times: 1 }; setLast(u); try { localStorage.setItem(LAST, JSON.stringify(u)) } catch { /* not kept */ }
    if (open) setEdit({ id: s.id, fresh: true }); else close()
  }
  const place = (staffId: string, d: string, minute: number, area: string | null, open = true) => {
    const p = data.people.find(x => x.id === staffId), free = freeAround(staffId, d, minute, shifts, data.check), length = usualLength([...shifts, ...templates]) ?? Math.max(60 * (data.check.shortest_hours ?? 0), 360), span = free && clickSpan(minute, length, free)
    if (!span) { onSaid(`${p?.first ?? 'They'} ${free ? 'has less than an hour free then' : 'is not free then'}. To put a shift there anyway, press and drag.`); return }
    put(staffId, d, span.from, span.to, usualBreak(span.to - span.from, shifts, award), area, open)
  }
  /** Where a day begins for a button that has no hour of its own: when the shop opens, or 9. */
  const opens = (d: string) => (data.needs.find(n => n.date === d)?.hours?.[0]?.hour ?? 9) * 60
  const from = (staffId: string, d: string, area: string | null) => { const o = opens(d), m = [o, ...Array.from({ length: 48 }, (_, i) => o + (i + 1) * 30)].find(t => t < 1440 && freeAround(staffId, d, t, shifts, data.check)); place(staffId, d, m ?? o, area) }
  const chip = (at: NonNullable<typeof spot>, u: Usual) => { const a = minuteOf(at.day, `${at.day}T${u.start}`), z = minuteOf(at.day, `${at.day}T${u.end}`); return { from: a, to: z <= a ? z + 1440 : z } }
  const chipWhy = (u: Usual) => { if (!spot) return null; const c = chip(spot, u), no = whyNotFree(spot.staff, atMinute(spot.day, c.from), atMinute(spot.day, c.to), freeCheck(shifts, data.check), [], u.break_minutes); return no ? no[0].toUpperCase() + no.slice(1) : null }
  const drawn = useDeferredValue(live), onRows = useMemo(() => (drawn ? shifts.map(s => (s.id === drawn.id ? drawn : s)) : shifts), [drawn, shifts])
  const openSheet = (s: OpenSheet) => { if (s.k === 'shift') { setOn(null); setLive(null); setEdit({ id: s.id, who: s.give }) } else { close(); setOn(s) } }
  if (!ready) return <div aria-busy="true" style={{ height: 260, borderRadius: 14, background: L.bg }} />
  const overview = zoom === 'weeks' || (!wide && zoom === 'week')
  // TEAM-7 — on a laptop the week by person is the grid of cells. "Wide hours in the week" (What to show) still gives the hour-by-hour week.
  const grid = wide && zoom === 'week' && !view.close
  const mode: Mode = zoom === 'day' ? 'day' : zoom === 'weeks' ? 'weeks' : view.group === 'area' ? 'area' : 'person'
  const onMode = (m: Mode) => (m === 'day' ? keep('day', view) : m === 'weeks' ? keep('weeks', view) : keep('week', { ...view, group: m === 'area' ? 'area' : view.group === 'area' ? 'none' : view.group }))
  const openShift = openId ? data.open.find(o => o.id === openId) : null
  const foot = <>{empty.map(a => <p key={a.name} style={{ fontSize: grid ? 13 : 14.5, margin: grid ? '2px 0' : '8px 0 0' }}><b>{a.name}:</b> nobody {a.days.length === shown.length && shown.length > 1 ? 'all week' : `on ${a.days.map(d => dayName(d)).join(', ').replace(/, ([^,]*)$/, ' and $1')}`}.</p>)}
      {view.group === 'area' && !known.length && <p style={{ fontSize: grid ? 13 : 14.5, color: grid ? undefined : L.muted }}>You have no areas yet. Add them in <a href="/dashboard/staff/rules" style={{ color: grid ? 'inherit' : L.text }}>Roster rules</a>, then pick one on a shift.</p>}</>
  return (
    <section aria-label="Schedule" data-fill={wide || undefined} style={{ color: L.text, ...(wide ? { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, height: '100%', position: 'relative' } : {}) }}>
      {/* TEAM-7 — the one tool row. It took the place of the row of view buttons, What to show, + Open shift, Undo and Redo that stood here, and of the page's own header. */}
      <RosterBar base={bar} view={{ mode, onMode, areas: known, area: pick.area, onArea: id => setPick(p => ({ ...p, area: id })), find, onFind: setFind, undo: past.undo, redo: past.redo, onShow: () => setSheet('view'), filters, onClear: () => { setPick(EVERYONE); setFind(''); setOnly(null) },
        more: data.owner ? [{ label: '+ Open shift', hint: 'A shift for whoever asks for it first', run: () => setSheet('open') }] : [] }} />
      {slot}
      <div data-roster-body style={wide ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: grid ? 'hidden' : 'auto', padding: grid ? 0 : '8px 12px', ['--roster-room' as string]: 'max(240px, calc(100dvh - 330px))' } : { padding: '10px 12px' }}>
      {wide && zoom === 'day' && <div role="tablist" aria-label="Day" style={{ display: 'flex', gap: 4, marginBottom: 6, flexShrink: 0 }}>{days.map(d => <button key={d} type="button" role="tab" className="m-tap-ok" aria-selected={d === day} onClick={() => setDay(d)} style={{ ...btn(d === day), flex: 1, minHeight: 30, height: 30 }}>{dayName(d).slice(0, 3)} {Number(d.slice(8, 10))}</button>)}</div>}
      <div style={{ display: 'flex', gap: grid ? 0 : 12, alignItems: grid ? 'stretch' : 'flex-start', ...(grid ? { flex: 1, minHeight: 0 } : {}) }}><div style={{ flex: 1, minWidth: 0, ...(grid ? { display: 'flex', minHeight: 0 } : {}) }}>
      {grid ? <WeekGrid data={lined} days={days} rows={rows} view={view} cols={editing ? [] : cols /* the panel is beside it: the days get the room, as in the hour view */} onSort={sort} shifts={onRows} breaches={breaches} editing={editing?.id ?? null} roomy={roomy} look={look} areas={known} foot={empty.length || (view.group === 'area' && !known.length) ? foot : undefined}
          onShift={id => openSheet({ k: 'shift', id })} onEmpty={(id, d, at, area) => setSpot({ staff: id, first: data.people.find(p => p.id === id)?.first ?? '', day: d, ...at, area })} onPerson={id => openSheet({ k: 'person', id })} onDay={go} onOpen={setOpenId} onAddOpen={data.owner ? () => setSheet('open') : null} />
        : !overview ? <DayLine data={lined} zoom={zoom === 'day' ? 'day' : 'week'} days={days} day={day} onDay={setDay} rows={rows} nobody={[]} view={{ ...view, cols }} onSort={sort} site={site} venue={venue} shifts={onRows} breaches={breaches} dirty={tools.dirty} still={wide && !!editing && zoom === 'week'} editing={editing?.id ?? null} onSheet={openSheet} onChange={onChange} onPlace={(id, d, m, a) => place(id, d, m, a)} onDraw={(id, d, a, z, area) => put(id, d, a, z, usualBreak(z - a, shifts, award), area, true)} onReload={onReload} />
        : zoom === 'weeks' && !span.data ? span.error ? <p role="alert" style={{ fontSize: 15 }}>The four weeks could not be loaded. <button type="button" style={btn()} onClick={() => void span.reload()}>Try again</button></p> : <div aria-busy="true" style={{ height: 260, borderRadius: 14, background: L.bg }} />
          : <div style={{ background: L.bg, borderRadius: 14, border: '1px solid ' + L.line, padding: 10 }}>
            {zoom === 'weeks' && <p style={{ fontSize: 14, color: L.muted, margin: '0 0 6px' }}>{dayShort(week)} to {dayShort(until)}. Tap a day to open it. “Out” means your staff can see that week.</p>}
            <WeeksView days={shown.length > 1 ? shown : days} today={data.today} rows={rows} shifts={all} away={zoom === 'weeks' ? span.data!.away : data.away} open={zoom === 'weeks' ? span.data!.open : data.open} unavailable={zoom === 'weeks' ? span.data!.unavailable : data.check.unavailable} pay={data.pay}
              weeks={{ ...(span.data?.weeks ?? {}), [week]: published ? 'published' : shifts.length ? 'draft' : 'empty' }} inWeek={d => d >= week && d <= addDays(week, 6)} onDay={go}
              onShift={s => { const mine = shifts.find(x => x.id === s.id); if (mine) openSheet({ k: 'shift', id: mine.id }); else go(s.start_time.slice(0, 10)) }} onEmpty={(id, d, at, area) => { if (d < week || d > addDays(week, 6)) { go(d); return } setSpot({ staff: id, first: data.people.find(p => p.id === id)?.first ?? '', day: d, ...at, area }) }} onPerson={id => openSheet({ k: 'person', id })} />
          </div>}
      </div>
      {editing && <ShiftPanel key={editing.id} shift={editing} wide={wide} start={edit?.who ? 'who' : undefined} fresh={edit?.fresh} shop={hoursShown([editing.start_time.slice(0, 10)], shifts.filter(s => s.id !== editing.id), data.needs)} data={lined} shifts={shifts} breaches={breaches} week={days} site={site} areas={areas} usual={usual} tools={tools} undo={past.undo} onLive={setLive} onChange={onChange} onSettle={settle} onEveryWeek={people.find(p => p.id === editing.staff_member_id)?.gone ? null : () => openSheet({ k: 'pattern', id: editing.staff_member_id })} onClose={close} />}
      </div>
      {spot && <QuickAdd at={spot} usual={usual} why={chipWhy} onClose={() => setSpot(null)} onPick={u => { const c = chip(spot, u); put(spot.staff, spot.day, c.from, c.to, u.break_minutes, spot.area, false) }} onDraw={() => { const s = spot; setSpot(null); from(s.staff, s.day, s.area) }} />}
      {!grid && foot}
      </div>
      {openShift && (data.owner && !tools.dirty ? <CoverSheet id={openShift.id} venue={venue} onClose={() => setOpenId(null)} onChanged={async () => onReload('roster')} /> : <OwnerSheet title={`Open shift, ${dayShort(openShift.start.slice(0, 10))}`} onClose={() => setOpenId(null)}><p style={{ fontSize: 15.5, lineHeight: 1.5 }}>{timesOf({ start_time: openShift.start, end_time: openShift.end })}{openShift.role ? `, ${openShift.role}` : ''}. {openShift.asked ? `${openShift.asked} asked for it.` : 'Nobody has asked for it yet.'}</p><p style={{ fontSize: 15, lineHeight: 1.5, color: L.muted }}>{data.owner ? 'You have changes that are not saved. Save the draft first, then fill this one, so neither is lost.' : 'The owner decides who gets an open shift.'}</p></OwnerSheet>)}
      {on && <ScheduleSheets sheet={on} set={s => (s ? openSheet(s) : setOn(null))} data={lined} days={days} day={zoom === 'day' || !wide ? day : days.includes(data.today) ? data.today : days[0]} shifts={shifts} breaches={breaches} site={site} tools={tools} hours={id => rows.find(r => r.p.id === id)?.hours ?? weekHours(id, week, [...shifts.filter(s => !s.absent), ...data.check.near])} onChange={onChange} onAdd={(id, d) => from(id, d, null)} onReload={onReload} />}
      {sheet === 'open' && <OpenShiftSheet today={data.today} onClose={() => setSheet(null)} onDone={msg => { setSheet(null); onSaid(msg); onReload('wants') }} />}
      {sheet === 'view' && <OwnerSheet title="What to show" onClose={() => setSheet(null)}>
        <label style={{ display: 'block', fontSize: 15, marginTop: 8 }}>Put people together by<select value={view.group} onChange={e => change({ group: e.target.value as View['group'] })} style={pickStyle}><option value="none">Nothing, one list</option><option value="job">Job</option><option value="area">Area</option></select></label>
        <label style={{ display: 'block', fontSize: 15, marginTop: 8 }}>Order<select value={['start', 'name', 'under'].includes(view.sort) ? view.sort : 'start'} onChange={e => change({ sort: e.target.value as SortBy, down: false })} style={pickStyle}><option value="start">Who starts first</option><option value="name">Name</option><option value="under">Furthest under their hours</option></select></label>
        {([['area', 'Only this area', known.map(a => [a.id, a.name])], ['job', 'Only this job', jobs.map(j => [j, j])], ['person', 'Only this person', people.map(p => [p.id, p.name])]] as Array<[keyof Pick3, string, string[][]]>).map(([k, t, xs]) => xs.length > 0 && <label key={k} style={{ display: 'block', fontSize: 15, marginTop: 8 }}>{t}<select value={pick[k]} onChange={e => setPick(p => ({ ...p, [k]: e.target.value }))} style={pickStyle}><option value="">Everyone</option>{xs.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>)}
        <p style={{ fontSize: 15, margin: '14px 0 0', fontWeight: 600 }}>Beside each name</p>
        {(Object.keys(COLS) as Col[]).filter(c => (c !== 'phone' || data.owner) && (c !== 'cost' || data.pay)).map(c => <label key={c} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, fontSize: 15.5 }}><input type="checkbox" data-testid="roster-column-toggle" data-col={c} data-on={view.cols.includes(c)} checked={view.cols.includes(c)} onChange={e => change({ cols: e.target.checked ? (Object.keys(COLS) as Col[]).filter(x => x === c || view.cols.includes(x)) : view.cols.filter(x => x !== c) })} style={{ width: 24, height: 24, accentColor: '#2D5240' }} /><span>{COLS[c].label}<span style={{ display: 'block', fontSize: 14, color: L.muted }}>{COLS[c].help}</span></span></label>)}
        {wide && <label style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, fontSize: 15.5 }}><input type="checkbox" checked={view.close} onChange={e => change({ close: e.target.checked })} style={{ width: 24, height: 24, accentColor: '#2D5240' }} /><span>Wide hours in the week<span style={{ display: 'block', fontSize: 14, color: L.muted }}>Scroll sideways through the week, hour by hour</span></span></label>}
      </OwnerSheet>}
      <RosterStrip look={look} inline={!wide} counts={counts} only={only} onOnly={setOnly} onOpen={() => { if (!grid) keep('week', { ...view, close: false }); setTimeout(() => document.querySelector('[data-week-grid]')?.scrollTo({ top: 0 }), 60) }} onShort={() => { const d = short.find(x => x.n)?.d; if (d) go(d) }} hours={money.hours} wages={money.wages} tabs={drawer} ask={ask} />
    </section>
  )
}
