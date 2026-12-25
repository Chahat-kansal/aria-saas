'use client'
/**
 * TEAM-5 — the one schedule. There were three views of the same week (a grid by person, a list by area and Day line), each able to do things the
 * others could not. This is one: a row for each person, at a day, a week or four weeks, with the columns, groups and people the owner picks.
 * Every change is an edit to the page's own draft, saved and published with its own buttons.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { addDays, at as atMinute, dayName, dayShort, freeCheck, hourCells, hoursShown, landing, minuteOf, paidHours, retime, shortStretches, timesOf, weekHours, type Fix } from '@/lib/staff/dayline'
import { stripCounts, usualArea } from '@/lib/staff/schedule-grid'
import { giveTo, heldFast } from '@/lib/staff/shift-edits'
import { moved, stamped } from '@/lib/staff/schedule-moves'
import { readTyped } from '@/lib/staff/typed-shift'
import type { PricedDay } from '@/lib/staff/roster-price'
import { LOOKS, type Look } from '@/lib/staff/schedule-look'
import { mealMinutesNeeded } from '@/lib/staff/award-rules'
import { breakAt, clickSpan, endOf, freeAround, lineOf, newLine, toShift, usualBreak, usualLength, usualShifts, type Usual } from '@/lib/staff/shift-line'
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
import { btn, send } from './hr-ui'
import { CoverSheet, OpenShiftSheet, OwnerSheet } from './NeedsYou'
import { ProblemList, ShapeTab, WhoCanCome, type CoverAsk } from './DrawerTabs'
import { DARK, skin } from './grid-bits'
import { LeaveForm, ManyBar } from './GridForms'
import GridMenu, { type GridItem } from './GridMenu'
import PersonCard, { Balance } from './PersonCard'
import PhoneDay from './PhoneDay'
import RosterBar, { type BarBase, type Mode, type Preset } from './RosterBar'
import RosterStrip, { type DrawerTab, type Only } from './RosterStrip'
import WeekGrid, { usualTimes, type Brush, type MenuFor, type Spot2 } from './WeekGrid'
import type { RuleBreach } from './RosterRuleCheck'
import WeeksView, { type WeeksShift } from './WeeksView'

const KEY = 'aria.schedule', LAST = 'aria.lastShift', ZOOMS: Array<[Zoom, string]> = [['day', 'Day'], ['week', 'Week'], ['weeks', '4 weeks']], URL = '/api/staff/roster/dayline'
const pickStyle = { width: '100%', minHeight: 48, marginTop: 4, fontSize: 16, borderRadius: 10, background: L.up, color: L.text, border: '1px solid ' + L.line, padding: '0 10px' } as const
/** Asked for just before another week is opened: this view starts again with that week, so what to land on is kept here for a moment. */
let landOn: { day?: string; range?: { from: string; to: string } | null } | null = null
const mondayOf = (d: string) => addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7))
export default function Schedule({ data, week, days, site, venue, shifts, breaches, tools, areas, published, templates, past, bar, drawer, ask, money, slot, look, roomy, saved, priced, wageTarget, bid, focus, side, onChange, onPatch, onReload, onWeek, onSaid }: {
  /** TEAM-7 — the page's half of the tool row, the cards for the drawer, the week's totals, and the Aria draft panel that drops under the tool row. */ bar: BarBase; drawer: DrawerTab[]; ask?: { tab: string; n: number } | null; money: { hours: number | null; wages: string | null }; slot?: ReactNode; look: Look; /** 44px rows instead of 26px. */ roomy: boolean; /** The week as it was last saved, to put a day back. */ saved: ShiftEntry[] | null; priced: PricedDay[] | null; /** The wages that would meet the week's target, in cents, from the sales plan. null = not known. */ wageTarget: number | null; bid: string | null; /** Whose row to bring into sight: sent here from their timecard. */ focus: string | null; /** Their timecard, to stand beside the week. */ side: ReactNode
  data: DayLineData; week: string; days: string[]; site: string | null; venue: string; shifts: ShiftEntry[]; breaches: RuleBreach[]; tools: RosterTools; areas: Array<{ id: string; name: string }>; published: boolean; /** Shifts in the shop's saved templates, for the usual ones. */ templates: ShiftEntry[]; past: { undo: (() => void) | null; redo: (() => void) | null }
  onChange: (next: ShiftEntry[], said?: string) => void; /** The same shift with a cost worked out later. Not an edit, so not a step to undo. */ onPatch: (id: string, patch: Partial<ShiftEntry>) => void; onReload: (what: 'wants' | 'roster') => void
  /** Open another week. The page asks first when there are changes that are not saved; false = they stayed. */ onWeek: (monday: string) => boolean; onSaid: (words: string) => void
}) {
  const [on, setOn] = useState<OpenSheet | null>(null), [edit, setEdit] = useState<{ id: string; who?: boolean; /** Just put down. */ fresh?: boolean } | null>(null), [live, setLive] = useState<ShiftEntry | null>(null), [spot, setSpot] = useState<(Spot & { area: string | null }) | null>(null), [last, setLast] = useState<Usual | null>(null), [wide, setWide] = useState(true), [zoom, setZoom] = useState<Zoom>('week'), [view, setView] = useState<View>(VIEW), [pick, setPick] = useState<Pick3>(EVERYONE), [sheet, setSheet] = useState<'view' | 'open' | null>(null), [find, setFind] = useState(''), [only, setOnly] = useState<Only>(null), [openId, setOpenId] = useState<string | null>(null), [openDay, setOpenDay] = useState<string | null>(null)
  // What the hand is holding: a copied or cut shift, or a usual shift; who is ticked; the menu, the card and the leave form.
  const [clip, setClip] = useState<{ s: ShiftEntry; cut: boolean } | null>(null), [brush, setBrush] = useState<Brush | null>(null), [picked, setPicked] = useState<ReadonlySet<string>>(new Set()), [menu, setMenu] = useState<{ m: MenuFor; at: Spot2 } | null>(null), [card, setCard] = useState<{ id: string; at: Spot2; pinned: boolean } | null>(null), [leaveFor, setLeaveFor] = useState<{ ids: string[]; day: string; hours: { from: string; to: string } | null } | null>(null), [cover, setCover] = useState<CoverAsk | null>(null), [pull, setPull] = useState<{ tab: string; n: number } | null>(ask ?? null), [tab, setTab] = useState<string | null>(null), [words, setWords] = useState<string | null>(null), [range, setRange] = useState<{ from: string; to: string } | null>(() => landOn?.range ?? null), [quiet, setQuiet] = useState('')
  useEffect(() => { if (ask) setPull(ask) }, [ask])
  const openTab = (t: string) => setPull(v => ({ tab: t, n: (v?.n ?? 0) + 1 }))
  const [day, setDay] = useState(() => (landOn?.day && days.includes(landOn.day) ? landOn.day : days.includes(data.today) ? data.today : days[0])), [ready, setReady] = useState(false)
  useEffect(() => { landOn = null }, [])
  useEffect(() => { if (openDay && !data.open.some(o => o.start.slice(0, 10) === openDay)) setOpenDay(null) }, [data.open, openDay])   // the last one went: the list does not come back by itself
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
  useEffect(() => { setOn(null); setEdit(null); setSpot(null); setMenu(null); setCard(null); setPicked(new Set()); setOpenDay(null); setDay(d => (d >= week && d <= addDays(week, 6) ? d : data.today >= week && data.today <= addDays(week, 6) ? data.today : week)) }, [week, data.today])

  const until = addDays(week, 27), span = useRead<SpanData>(zoom === 'weeks' ? `${URL}?week_start=${week}&to=${until}${site ? `&outlet_id=${site}` : ''}` : null, { what: 'the four weeks', quiet: true })
  const phones = useRead<{ phones: Record<string, string> }>(data.owner && (view.cols.includes('phone') || !!card || menu?.m.k === 'person') ? `${URL}?phones=1` : null, { what: 'phone numbers', quiet: true }).data?.phones
  const cols = view.cols.filter(c => (c !== 'phone' || data.owner) && (c !== 'cost' || data.pay))
  // This week is the one on screen, edits and all; the other three are as they were saved.
  const all = useMemo<WeeksShift[]>(() => (zoom === 'weeks' ? [...shifts, ...(span.data?.shifts ?? []).filter(s => s.start_time.slice(0, 10) > addDays(week, 6) || (s.elsewhere && !shifts.some(x => x.id === s.id))).map(s => ({ ...s, absent: s.absent || undefined }))] : shifts), [zoom, shifts, span.data, week])
  const shown = useMemo(() => (zoom === 'weeks' ? Array.from({ length: 28 }, (_, i) => addDays(week, i)) : zoom === 'day' || (!wide && zoom !== 'week') ? [day] : range ? days.filter(d => d >= range.from && d <= range.to) : days), [zoom, wide, week, day, days, range])
  const people = useMemo(() => [...data.people, ...offTheList(data.people, all)], [data, all])
  const bad = useMemo(() => { const n = new Map<string, number>(); for (const b of breaches) if (b.staff_member_id) n.set(b.staff_member_id, (n.get(b.staff_member_id) ?? 0) + 1); return n }, [breaches])
  const { rows: allRows, hidden: hid } = useMemo(() => scheduleRows({ people, week, shifts: all, near: data.check.near, shown, view: { ...view, cols }, pick, areas, phones, pay: data.pay, bad: id => bad.get(id) ?? 0 }), [people, week, all, data, shown, view, pick, areas, phones, bad]) // eslint-disable-line react-hooks/exhaustive-deps -- cols follows view and data
  // TEAM-7 — the search box and the strip's Problems and Leave buttons narrow the rows already worked out; they never change the sums on them.
  const rows = useMemo(() => { const q = find.trim().toLowerCase(), end = addDays(week, 6); return allRows.filter(r => (!q || r.p.name.toLowerCase().includes(q)) && (only !== 'bad' || r.bad > 0) && (only !== 'leave' || data.away.some(a => a.staff_id === r.p.id && !a.asked && a.from <= end && a.to >= week))) }, [allRows, find, only, data.away, week])
  const hidden = hid + new Set(allRows.map(r => r.p.id)).size - new Set(rows.map(r => r.p.id)).size
  const short = useMemo(() => { if (data.needs_waiting) return []; const r = hoursShown(days, shifts, data.needs); return days.map(d => ({ d, n: shortStretches(hourCells(d, r.from, r.to, shifts, data.needs.find(x => x.date === d))).length })) }, [days, shifts, data.needs, data.needs_waiting])
  const counts = useMemo(() => stripCounts({ week, shifts, open: data.open, away: data.away, breaches, shortStretches: data.needs_waiting ? null : short.reduce((t, x) => t + x.n, 0), published: bar.status.published, waiting: bar.status.waiting, dirty: bar.status.dirty }), [week, shifts, data.open, data.away, data.needs_waiting, breaches, short, bar.status.published, bar.status.waiting, bar.status.dirty])
  const known = useMemo(() => { const m = new Map(areas.map(a => [a.id, a.name])); for (const s of all) if (s.area_id && !m.has(s.area_id)) m.set(s.area_id, s.area_name ?? 'Another area'); return [...m].map(([id, name]) => ({ id, name })) }, [areas, all])
  const empty = view.group === 'area' && zoom !== 'weeks' ? emptyAreaDays(known.filter(a => !pick.area || a.id === pick.area), shown, shifts) : []
  const jobs = [...new Set(data.people.map(p => p.job))].sort(), filters = [pick.area && (known.find(a => a.id === pick.area)?.name ?? 'One area'), pick.job, pick.person && people.find(p => p.id === pick.person)?.name, find.trim() && `“${find.trim()}”`, only === 'bad' && 'people with a problem', only === 'leave' && 'people on leave'].filter(Boolean) as string[]
  const lined = { ...data, people }
  const go = (d: string) => { const m = mondayOf(d); if (m !== week) { landOn = { day: d }; if (!onWeek(m)) { landOn = null; return } } setDay(d); keep('day', view) }
  /** Today, or a whole week, whatever was on screen before. */
  const preset = (p: Preset) => { const w0 = mondayOf(data.today), w = p === 'last-week' ? addDays(w0, -7) : p === 'next-week' ? addDays(w0, 7) : w0; if (p === 'today') { go(data.today); return } landOn = null; if (w !== week && !onWeek(w)) return; setRange(null); keep('week', { ...view, close: false }) }
  /** Days inside one week show just those days; one day opens that day; more than a week opens four weeks from the first Monday. */
  const dates = (a: string, z: string) => { if (a === z) { go(a); return } const m = mondayOf(a), long = z > addDays(m, 6), r = long || (a === m && z === addDays(m, 6)) ? null : { from: a, to: z }; if (m !== week) { landOn = { range: r }; if (!onWeek(m)) { landOn = null; return } } setRange(r); keep(long ? 'weeks' : 'week', { ...view, close: false }) }
  const sort = (k: SortBy) => change(view.sort === k ? { down: !view.down } : { sort: k, down: false })
  // ── The shift on the panel, and putting new ones down ──
  const editing = edit ? shifts.find(s => s.id === edit.id) ?? null : null, close = useCallback(() => { setEdit(null); setLive(null); setWords(null) }, [])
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
  // The two weeks before, as saved: an empty week still offers the shifts this shop really uses, and knows where each person mostly works.
  const before = useRead<SpanData>(`${URL}?week_start=${addDays(week, -14)}&to=${addDays(week, -1)}${site ? `&outlet_id=${site}` : ''}`, { what: 'the two weeks before', quiet: true }).data?.shifts, past14 = useMemo(() => (before ?? []).filter(s => !s.absent), [before])
  const usual = useMemo(() => { const all = usualShifts([...shifts, ...templates, ...past14], 5); return last ? [last, ...all.filter(u => u.start !== last.start || u.end !== last.end)].slice(0, 5) : all }, [shifts, templates, last, past14])
  useEffect(() => { try { const u = JSON.parse(localStorage.getItem(LAST) ?? 'null') as Usual | null; if (u && /^\d\d:\d\d$/.test(u.start) && /^\d\d:\d\d$/.test(u.end)) setLast({ start: u.start, end: u.end, break_minutes: Number(u.break_minutes) || 0, times: 1 }) } catch { /* none kept */ } }, [])
  const tick = useRef(0), settle = (xs: ShiftEntry[]) => { if (!data.pay) return; const mine = ++tick.current; for (const x of xs) setTimeout(() => { if (xs.length > 1 || mine === tick.current) void priceOf(x, x).then(c => { if (c && c.now !== null) onPatch(x.id, { cost_cents: c.now }) }) }, 260) }
  const award = (h: number) => mealMinutesNeeded([], h)
  /** A new shift for someone. With no area said, it goes where they mostly are this week. */
  const make = (staffId: string, d: string, from: number, to: number, brk: number, area: string | null): ShiftEntry | null => {
    const p = data.people.find(x => x.id === staffId); if (!p) return null
    const a = known.find(x => x.id === (area === '' ? '' : area || pick.area || usualArea(staffId, shifts) || usualArea(staffId, past14))), l = newLine(d, from, to, brk)
    return toShift({ ...l, parts: l.parts.map(x => (x.kind === 'work' ? { ...x, area_id: a?.id ?? null, area_name: a?.name ?? null } : x)) }, { id: crypto.randomUUID(), staff_member_id: p.id, staff_name: p.name, staff_color: p.color || '#7FB897', outlet_id: site, area_id: null, area_name: null, role: p.job === 'No job set' ? null : p.job, start_time: `${d}T00:00:00`, end_time: `${d}T01:00:00`, break_minutes: 0, hours: 0, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' })
  }
  /** On the draft at once. Undo takes it back. */
  const put = (staffId: string, d: string, from: number, to: number, brk: number, area: string | null, open: boolean) => {
    const s = make(staffId, d, from, to, brk, area); if (!s) return
    onChange([...shifts, s], `${data.people.find(x => x.id === staffId)?.first}, ${dayName(d)}, ${timesOf(s)}.`); settle([s]); setSpot(null)
    const u: Usual = { start: s.start_time.slice(11, 16), end: s.end_time.slice(11, 16), break_minutes: s.break_minutes, times: 1 }; setLast(u); try { localStorage.setItem(LAST, JSON.stringify(u)) } catch { /* not kept */ }
    if (open) setEdit({ id: s.id, fresh: true }); else close()
  }
  const whoIs = (id: string) => people.find(p => p.id === id), toWho = (id: string) => { const p = whoIs(id); return p ? { id: p.id, name: p.name, color: p.color } : null }
  /** What is wrong with where a shift landed, said after it landed: it is one Undo away, and the check marks it too. */
  const landed = (x: ShiftEntry, rest: ShiftEntry[]) => { const p = whoIs(x.staff_member_id), why = p ? landing(x, rest, data.check, p) : []; return `${p?.first ?? x.staff_name}, ${dayShort(x.start_time.slice(0, 10))}, ${timesOf(x)}.${why.length ? ` ${why.join(' ')}` : ''}` }
  const onto = (area: string | null) => ({ area, areas: known, newId: () => crypto.randomUUID() })
  const moveTo = (id: string, staffId: string, d: string, copy: boolean, area: string | null) => {
    const s = shifts.find(x => x.id === id), to = toWho(staffId); if (!s || !to) return
    if (whoIs(staffId)?.gone) { onSaid(`${to.name} is not on your team list now.`); return }
    const x = moved(s, to, d, { ...onto(area), copy }), rest = copy ? shifts : shifts.filter(q => q.id !== id)
    onChange([...rest, x], `${copy ? 'Copied. ' : ''}${landed(x, rest)}`); settle([x])
  }
  /** What is in the hand goes on each of these days. A copy is put down once; a usual shift stays in the hand until it is put back. */
  const stamp = (staffId: string, on: string[], area: string | null) => {
    const to = toWho(staffId); if (!to || !brush) return
    if (whoIs(staffId)?.gone) { onSaid(`${to.name} is not on your team list now.`); return }
    if (clip && !brush.usual) {
      const rest = clip.cut ? shifts.filter(x => x.id !== clip.s.id) : shifts, made = stamped(clip, to, on, onto(area)); if (!made.length) { onSaid('That is the shift you copied. Pick another day.'); return }
      onChange([...rest, ...made], made.length === 1 ? landed(made[0], rest) : `${made.length} copies on ${to.name.split(' ')[0]}’s row.`); settle(made); setBrush(null); if (clip.cut) setClip(null)
      return
    }
    const made = on.flatMap(d => { const a = minuteOf(d, `${d}T${brush.start}`), z = minuteOf(d, `${d}T${brush.end}`), s = make(staffId, d, a, z <= a ? z + 1440 : z, brush.brk, area); return s ? [s] : [] })
    onChange([...shifts, ...made], made.length === 1 ? landed(made[0], shifts) : `${made.length} shifts on ${to.name.split(' ')[0]}’s row.`); settle(made)
  }
  const hold = (s: ShiftEntry, cut: boolean) => { setClip({ s, cut }); setBrush({ label: `${cut ? 'Moving' : 'Copying'} ${s.staff_name.split(' ')[0]}, ${timesOf(s)}`, usual: null, start: s.start_time.slice(11, 16), end: s.end_time.slice(11, 16), brk: Number(s.break_minutes) || 0 }) }
  const paste = (staffId: string, d: string, area: string | null) => { if (!clip) return; moveTo(clip.s.id, staffId, d, !clip.cut, area); if (clip.cut) setClip(null); setBrush(null) }
  const change1 = (x: ShiftEntry, said: string) => { onChange(shifts.map(s => (s.id === x.id ? x : s)), said); settle([x]) }
  const takeOff = (s: ShiftEntry) => { onChange(shifts.filter(x => x.id !== s.id), `${s.staff_name.split(' ')[0]} is off ${dayName(s.start_time.slice(0, 10))}, ${timesOf(s)}. Undo brings it back.`) }
  const breakOn = (s: ShiftEntry) => {
    if (Number(s.break_minutes) > 0) { const x = { ...s, break_minutes: 0, break_at: null, parts: null }; change1({ ...x, hours: paidHours(x), cost_cents: 0 }, 'The break is out.'); return }
    const l = lineOf(s), long = endOf(l) - l.start, b = breakAt(l, l.start + long / 2, Math.max(30, award(long / 60) || 30)); if (!b) { onSaid('That shift is too short for a break.'); return }
    const x = toShift(b, s); change1({ ...x, cost_cents: 0 }, `${x.break_minutes} minute break in the middle.`)
  }
  const unassign = async (s: ShiftEntry) => { const n = s.staff_name.split(' ')[0]; if (!confirm(`Take ${n} off and offer this shift to everyone who is free?${tools.dirty ? ' Your changes are saved first.' : ''}`)) return; if (tools.dirty && !(await tools.save())) return; if (await send('/api/staff/cover', 'POST', { shift_id: s.id, action: 'open' })) tools.reload('It is an open shift now. Staff who are free can ask for it.') }
  const cantWorkOn = async (staffId: string, d: string) => { if (await send('/api/staff/availability', 'POST', { staff_member_id: staffId, available: false, specific_date: d })) { onSaid(`${whoIs(staffId)?.first} is marked as not able to work ${dayShort(d)}. Only that day.`); onReload('wants') } }
  const dayOf = (list: ShiftEntry[], staffId: string, d: string) => list.filter(s => s.staff_member_id === staffId && s.start_time.slice(0, 10) === d), putBack = (staffId: string, d: string) => { const was = dayOf(saved ?? [], staffId, d), ids = new Set(was.map(s => s.id)); onChange([...shifts.filter(s => !ids.has(s.id) && !dayOf([s], staffId, d).length), ...was], `${whoIs(staffId)?.first}’s ${dayName(d)} is back as it was saved.`) }
  const findCover = (id: string) => { setCard(null); setCover({ k: 'shift', id }); if (wide) openTab('cover') }
  const applyFix = (s: ShiftEntry, f: Fix) => { if (f.to === 'give') { openSheet({ k: 'shift', id: s.id, give: true }); return } const x = f.to === 'break' ? { ...s, break_minutes: f.minutes, break_at: null, parts: null } : retime(s, f.start, f.end); change1({ ...x, hours: paidHours(x), cost_cents: 0, confirmed_by_staff: false }, `Done: ${f.label.toLowerCase()}.`) }
  const items = (m: MenuFor, at: Spot2): { title: string; items: GridItem[] } | null => {
    if (m.k === 'shift') {
      const s = shifts.find(x => x.id === m.id); if (!s) return null
      const no = heldFast(s), d = s.start_time.slice(0, 10), past = d < data.today, gone = !!whoIs(s.staff_member_id)?.gone
      return { title: `${s.staff_name}, ${dayShort(d)}, ${timesOf(s)}`, items: [
        { id: 'edit', label: 'Edit', run: () => openSheet({ k: 'shift', id: s.id }) }, { id: 'copy', label: 'Copy', key: 'Ctrl+C', run: () => hold(s, false) }, { id: 'cut', label: 'Cut', key: 'Ctrl+X', no: no && 'It is locked or absent.', run: () => hold(s, true) }, { id: 'paste', label: 'Paste here', key: 'Ctrl+V', no: clip ? null : 'Nothing copied yet.', run: () => paste(s.staff_member_id, d, null) },
        { id: 'give', label: 'Give to someone', gap: true, no: no && 'It is locked or absent.', run: () => openSheet({ k: 'shift', id: s.id, give: true }) }, { id: 'find-cover', label: 'Find cover', run: () => findCover(s.id) }, { id: 'unassign', label: 'Unassign, make it open', no: !data.owner ? 'Only the owner can.' : past ? 'That day is over.' : no && 'It is locked or absent.', run: () => void unassign(s) },
        { id: 'break', label: Number(s.break_minutes) > 0 ? 'Take the break out' : 'Add a break', gap: true, no: no && 'It is locked or absent.', run: () => breakOn(s) }, { id: 'leave', label: 'Leave or absent', no: gone ? 'Not on your team now.' : null, run: () => setLeaveFor({ ids: [s.staff_member_id], day: d, hours: { from: s.start_time.slice(11, 16), to: s.end_time.slice(0, 10) > d ? '23:59' : s.end_time.slice(11, 16) } }) },
        { id: 'lock', label: s.locked ? 'Unlock' : 'Lock', no: s.absent ? 'They are marked absent.' : null, run: () => onChange(shifts.map(x => (x.id === s.id ? { ...x, locked: !s.locked } : x)), s.locked ? 'Unlocked.' : 'Locked.') }, { id: 'comment', label: 'Comment', no: no && 'It is locked or absent.', run: () => { setWords(s.id); openSheet({ k: 'shift', id: s.id }) } }, { id: 'take-off', label: 'Take off', no: s.locked ? 'Unlock it first.' : null, run: () => takeOff(s) },
      ] }
    }
    const id = m.k === 'person' ? m.id : m.staff, p = whoIs(id); if (!p) return null
    const gone = p.gone ? 'Not on your team list now.' : null
    if (m.k === 'empty') { const d = m.day, changed = !!saved && JSON.stringify(dayOf(saved, id, d)) !== JSON.stringify(dayOf(shifts, id, d)), add = () => setSpot({ staff: id, first: p.first, day: d, ...at, area: m.area })
      return { title: `${p.name}, ${dayShort(d)}`, items: [{ id: 'add', label: 'Add a shift here', no: gone, run: () => from(id, d, m.area) }, { id: 'usual', label: 'Usual shifts', no: gone, run: add }, { id: 'paste', label: 'Paste', key: 'Ctrl+V', no: gone ?? (clip ? null : 'Nothing copied yet.'), run: () => paste(id, d, m.area) }, { id: 'leave', label: 'Leave', gap: true, no: gone, run: () => setLeaveFor({ ids: [id], day: d, hours: null }) }, { id: 'cant-work', label: `Can’t work ${dayName(d)} ${Number(d.slice(8, 10))}`, no: gone ?? (!data.owner ? 'Only the owner can.' : d < data.today ? 'That day is over.' : null), run: () => void cantWorkOn(id, d) }, { id: 'restore', label: 'Put back as saved', gap: true, no: changed ? null : 'Nothing has changed here since it was saved.', run: () => putBack(id, d) }] } }
    const num = phones?.[id], pin = () => setCard({ id, at, pinned: true })
    return { title: p.name, items: [{ id: 'repeating', label: 'Repeating weeks', no: gone, run: () => openSheet({ k: 'pattern', id }) }, { id: 'availability', label: 'When they can work', no: gone ?? (data.owner ? null : 'Only the owner can.'), run: () => openSheet({ k: 'free', id }) }, { id: 'leave', label: 'Give leave', no: gone, run: () => setLeaveFor({ ids: [id], day: days.includes(data.today) ? data.today : days[0], hours: null }) }, { id: 'leave-balance', label: data.owner ? <Balance bid={bid} id={id} /> : 'Leave balance', no: data.owner ? null : 'Only the owner sees this.', run: pin }, { id: 'week-outline', label: 'Week outline', gap: true, run: pin }, { id: 'call', label: num ? `Call ${num}` : 'Call', href: num ? `tel:${num}` : undefined, no: !data.owner ? 'Only the owner sees numbers.' : phones && !num ? 'No phone number on file.' : null },
      ...(focus === id ? [{ id: 'timecard', label: <span data-testid="roster-to-timecard">Back to the timecard</span>, href: `/dashboard/staff/timecard?staff=${id}&week=${week}` }] : [])] }
  }
  // Ctrl+C, X and V work on what the pointer is over, or what has the focus. Escape puts down what is in the hand.
  const keysNow = useRef<(e: KeyboardEvent) => void>(() => undefined)
  keysNow.current = e => {
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [role=dialog], [role=menu]')) return
    if (e.key === 'Escape') { if (brush) setBrush(null); else if (picked.size && !editing) setPicked(new Set()); return }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !['c', 'x', 'v'].includes(e.key.toLowerCase())) return
    const g = document.querySelector('[data-week-grid]'), near = <T extends string>(t: T) => (g?.querySelector<HTMLElement>(`[data-testid="${t}"]:hover`) ?? (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(`[data-testid="${t}"]`)) || null, k = e.key.toLowerCase(), c = near('shift-chip'), cell = near('roster-cell')
    if (k === 'v') { if (clip && cell && cell.dataset.staffId !== 'open') { e.preventDefault(); paste(cell.dataset.staffId!, cell.dataset.day!, null) } return }
    const s = c && c.dataset.staffId !== 'open' ? shifts.find(x => x.id === c.dataset.shiftId) : null; if (!s || (k === 'x' && heldFast(s)) || window.getSelection()?.toString()) return
    e.preventDefault(); hold(s, k === 'x'); if (k === 'c') { setBrush(null); onSaid('Copied. Point at a day and press Ctrl+V.') }
  }
  useEffect(() => { const f = (e: KeyboardEvent) => keysNow.current(e); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [])
  // A name rested on for a moment shows the person's card.
  const rest = useRef<ReturnType<typeof setTimeout>>(), peek = useCallback((id: string | null, at?: Spot2) => { clearTimeout(rest.current); if (id && at) rest.current = setTimeout(() => setCard(c => (c?.pinned ? c : { id, at, pinned: false })), 450); else setCard(c => (c?.pinned ? c : null)) }, [])
  useEffect(() => () => clearTimeout(rest.current), [])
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
  const openSheet = (s: OpenSheet) => { setCard(null); if (s.k === 'shift') { setOn(null); setLive(null); setEdit({ id: s.id, who: s.give }) } else { close(); setOn(s) } }
  if (!ready) return <div aria-busy="true" style={{ height: 260, borderRadius: 14, background: L.bg }} />
  const overview = zoom === 'weeks' || (!wide && zoom === 'week')
  // TEAM-7 — on a laptop the week by person is the grid of cells. "Wide hours in the week" (What to show) still gives the hour-by-hour week.
  const grid = wide && zoom === 'week' && !view.close
  const mode: Mode = zoom === 'day' ? 'day' : zoom === 'weeks' ? 'weeks' : view.group === 'area' ? 'area' : 'person'
  const onMode = (m: Mode) => { setRange(null); if (m === 'day') keep('day', view); else if (m === 'weeks') keep('weeks', view); else keep('week', { ...view, group: m === 'area' ? 'area' : view.group === 'area' ? 'none' : view.group }) }
  const phoneList = !wide && zoom === 'day' && !view.close, menuNow = menu ? items(menu.m, menu.at) : null, cardRow = card ? allRows.find(x => x.p.id === card.id) : undefined, ticked = data.people.filter(p => picked.has(p.id)), wideDays = shown.length && zoom === 'week' ? shown : days
  // A published shift changed inside the notice period: said once, over the roster, until it is published or put away.
  const late = published && tools.dirty ? breaches.filter(b => b.kind === 'short_notice' && b.shift_id && JSON.stringify(shifts.find(s => s.id === b.shift_id)) !== JSON.stringify(saved?.find(s => s.id === b.shift_id))) : [], lateKey = late.map(b => b.shift_id).join(), notice = lateKey && lateKey !== quiet ? late[0] : null
  const coverTab = (on: boolean) => <WhoCanCome ask={cover} data={data} shifts={shifts} site={site} phones={on} touch={!wide} onAsk={setCover} onGive={(s, p) => { change1({ ...giveTo(s, { id: p.id, name: p.name, color: whoIs(p.id)?.color }), cost_cents: p.cost_cents ?? 0 }, `${p.name} has it now. Not saved yet.`); setCover(null) }} onPut={(p, start, end, brk, role) => { const d = start.slice(0, 10), s0 = make(p.id, d, minuteOf(d, start), minuteOf(d, end), brk, null); if (!s0) return; const s = { ...s0, role: role ?? s0.role, cost_cents: p.cost_cents ?? 0 }; onChange([...shifts, s], `${p.name} is on your draft, ${timesOf(s)}. Not saved yet.`); setCover(null) }} />
  const drawerNow: DrawerTab[] = drawer.flatMap<DrawerTab>(t => (t.id === 'bad' ? [{ ...t, body: <><ProblemList breaches={breaches} shifts={shifts} data={data} onGo={id => openSheet({ k: 'shift', id })} onFix={applyFix} />{t.body}</> }, { id: 'cover', label: 'Who can come', body: coverTab(tab === 'cover') }]
    : t.id === 'money' ? [t /* the days against the plan are the page's own card (SalesPlanDrawer): a second copy here showed new hours beside old wages */, { id: 'shape', label: 'Shape', body: <ShapeTab days={days} shifts={shifts} data={data} areas={known} on={!wide || tab === 'shape'} /> }] : [t]))
  const sent = focus ? data.people.find(p => p.id === focus) ?? null : null
  const dayOpen = openDay ? data.open.filter(o => o.start.slice(0, 10) === openDay) : []
  const openShift = openId ? data.open.find(o => o.id === openId) : null
  const foot = <>{empty.map(a => <p key={a.name} style={{ fontSize: grid ? 13 : 14.5, margin: grid ? '2px 0' : '8px 0 0' }}><b>{a.name}:</b> nobody {a.days.length === shown.length && shown.length > 1 ? 'all week' : `on ${a.days.map(d => dayName(d)).join(', ').replace(/, ([^,]*)$/, ' and $1')}`}.</p>)}
      {view.group === 'area' && !known.length && <p style={{ fontSize: grid ? 13 : 14.5, color: grid ? undefined : L.muted }}>You have no areas yet. Add them in <a href="/dashboard/staff/rules" style={{ color: grid ? 'inherit' : L.text }}>Roster rules</a>, then pick one on a shift.</p>}</>
  return (
    <section aria-label="Schedule" data-fill={wide || undefined} style={{ color: L.text, ...(wide ? { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, height: '100%', position: 'relative' } : {}) }}>
      {/* TEAM-7 — the one tool row. It took the place of the row of view buttons, What to show, + Open shift, Undo and Redo that stood here, and of the page's own header. */}
      <RosterBar base={bar} view={{ mode, onMode, from: zoom === 'day' ? day : range && zoom === 'week' ? range.from : week, to: zoom === 'day' ? day : zoom === 'weeks' ? until : range ? range.to : addDays(week, 6), onPreset: preset, onDates: dates, areas: known, area: pick.area, onArea: id => setPick(p => ({ ...p, area: id })), find, onFind: setFind, undo: past.undo, redo: past.redo, onShow: () => setSheet('view'), filters, onClear: () => { setPick(EVERYONE); setFind(''); setOnly(null) },
        days, day, today: data.today, onDay: d => { setDay(d); if (zoom !== 'day') keep('day', view) }, short: new Set(short.filter(x => x.n).map(x => x.d)),
        more: [...(data.owner ? [{ label: '+ Open shift', hint: 'A shift for whoever asks for it first', run: () => setSheet('open') }] : []), ...(!wide ? [{ label: 'Hour by hour', hint: 'The day as bars you can drag', on: view.close, run: () => change({ close: !view.close }) }] : [])] }} />
      {slot}
      {notice && <div role="alert" data-testid="notice-warning" data-shift-id={notice.shift_id ?? undefined} data-days={/asks for (\d+) days/.exec(notice.text)?.[1] ?? 'unknown'} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 12px', background: '#FAE3B8', color: '#6B4200', fontSize: 14, lineHeight: 1.4, flexShrink: 0 }}><span style={{ flex: 1 }}><b>{notice.text}</b>{late.length > 1 ? ` And ${late.length - 1} more, in Problems.` : ''} They are told when you publish.</span><button type="button" className="m-tap-ok" onClick={() => setQuiet(lateKey)} style={{ ...btn(), minHeight: 32, borderColor: '#6B4200', color: '#6B4200' }}>OK</button></div>}
      {sent && !side && <div data-testid="roster-sent-from" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '4px 12px', background: LOOKS[look].free, color: LOOKS[look].text, fontSize: 13.5, flexShrink: 0 }}><span style={{ flex: 1 }}><b>{sent.name}</b> is marked below.</span><a data-testid="roster-to-timecard" className="m-tap-ok" href={`/dashboard/staff/timecard?staff=${sent.id}&week=${week}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: wide ? 28 : 44, padding: '0 12px', borderRadius: 8, background: '#2D5240', color: '#fff', fontWeight: 600, textDecoration: 'none' }}>Back to the timecard</a></div>}
      {brush && <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '4px 12px', background: '#2D5240', color: '#fff', fontSize: 13.5, flexShrink: 0 }}><span style={{ flex: 1 }}><b>{brush.label}.</b> {clip?.cut && !brush.usual ? 'Click the day to move it to.' : 'Click a day, or drag along a row for several days.'}</span><button type="button" className="m-tap-ok" onClick={() => { setBrush(null); if (clip?.cut) setClip(null) }} style={{ ...btn(), minHeight: 28, height: 28, borderColor: 'rgba(255,255,255,.6)', color: '#fff' }}>Stop (Esc)</button></div>}
      <div data-roster-body data-skin={look} style={wide ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: grid ? 'hidden' : 'auto', padding: grid ? 0 : '6px 78px 6px 8px', background: LOOKS[look].paper, ['--roster-room' as string]: tab ? '300px' : 'max(240px, calc(100dvh - 252px))' } : { padding: phoneList ? 0 : '8px', background: LOOKS[look].paper }}>
      <style>{DARK}</style>
      {wide && zoom === 'day' && <div role="tablist" aria-label="Day" style={{ ...skin(look), display: 'flex', gap: 4, marginBottom: 6, flexShrink: 0 }}>{days.map(d => <button key={d} type="button" role="tab" className="m-tap-ok" aria-selected={d === day} onClick={() => setDay(d)} style={{ ...btn(d === day), flex: 1, minHeight: 30, height: 30 }}>{dayName(d).slice(0, 3)} {Number(d.slice(8, 10))}</button>)}</div>}
      <div data-testid={side ? 'split-view' : undefined} style={{ display: 'flex', gap: grid ? 0 : 12, alignItems: grid ? 'stretch' : 'flex-start', ...(grid ? { flex: 1, minHeight: 0 } : {}) }}><div style={{ flex: 1, minWidth: 0, ...(grid ? { display: 'flex', minHeight: 0 } : skin(look)) }}>
      {grid ? <WeekGrid data={lined} days={wideDays} rows={rows} view={view} cols={editing || side ? [] : cols /* the panel is beside it: the days get the room, as in the hour view */} onSort={sort} shifts={onRows} breaches={breaches} editing={editing?.id ?? null} roomy={roomy} look={look} areas={known} foot={empty.length || (view.group === 'area' && !known.length) ? foot : undefined} usual={editing || side ? null : usual} brush={brush} picked={picked} focus={focus}
          onTick={id => setPicked(v => { const n = new Set(v); if (n.has(id)) n.delete(id); else n.add(id); return n })} onTickAll={() => setPicked(v => { const ids = [...new Set(rows.filter(x => !x.p.gone).map(x => x.p.id))]; return ids.every(id => v.has(id)) ? new Set() : new Set(ids) })} onCover={findCover} onPeek={peek} onMove={moveTo} onPlace={(u, id, d, area) => { const a = minuteOf(d, `${d}T${u.start}`), z = minuteOf(d, `${d}T${u.end}`); put(id, d, a, z <= a ? z + 1440 : z, u.break_minutes, area, false) }} onBrush={stamp} onUsual={u => { setClip(null); setBrush(u && { label: `Putting on ${usualTimes(u)}`, usual: u.start + u.end, start: u.start, end: u.end, brk: u.break_minutes }) }} onMenu={(m, at) => { setCard(null); setMenu({ m, at }) }}
          onShift={id => openSheet({ k: 'shift', id })} onEmpty={(id, d, at, area) => setSpot({ staff: id, first: data.people.find(p => p.id === id)?.first ?? '', day: d, ...at, area })} onPerson={id => openSheet({ k: 'person', id })} onDay={go} onOpen={setOpenId} onOpenDay={setOpenDay} onAddOpen={data.owner ? () => setSheet('open') : null} />
        : phoneList ? <PhoneDay data={lined} day={day} days={days} rows={rows} shifts={onRows} breaches={breaches} look={look} areas={known} editing={editing?.id ?? null} onDay={setDay} onShift={id => openSheet({ k: 'shift', id })} onCover={findCover} onEmpty={(id, d, at, area) => setSpot({ staff: id, first: data.people.find(p => p.id === id)?.first ?? '', day: d, ...at, area })} onPerson={id => openSheet({ k: 'person', id })} onOpen={setOpenId} onMenu={(m, at) => setMenu({ m, at })} />
        : !overview ? <DayLine look={look} data={lined} zoom={zoom === 'day' ? 'day' : 'week'} days={days} day={day} onDay={setDay} rows={rows} nobody={[]} view={{ ...view, cols }} onSort={sort} site={site} venue={venue} shifts={onRows} breaches={breaches} dirty={tools.dirty} still={wide && !!editing && zoom === 'week'} editing={editing?.id ?? null} onSheet={openSheet} onChange={onChange} onPlace={(id, d, m, a) => place(id, d, m, a)} onDraw={(id, d, a, z, area) => put(id, d, a, z, usualBreak(z - a, shifts, award), area, true)} onReload={onReload} />
        : zoom === 'weeks' && !span.data ? span.error ? <p role="alert" style={{ fontSize: 15 }}>The four weeks could not be loaded. <button type="button" style={btn()} onClick={() => void span.reload()}>Try again</button></p> : <div aria-busy="true" style={{ height: 260, borderRadius: 14, background: L.bg }} />
          : <div style={{ background: L.bg, borderRadius: 14, border: '1px solid ' + L.line, padding: 10 }}>
            {zoom === 'weeks' && <p style={{ fontSize: 14, color: L.muted, margin: '0 0 6px' }}>{dayShort(week)} to {dayShort(until)}. Tap a day to open it. “Out” means your staff can see that week.</p>}
            <WeeksView days={shown.length > 1 ? shown : days} today={data.today} rows={rows} shifts={all} away={zoom === 'weeks' ? span.data!.away : data.away} open={zoom === 'weeks' ? span.data!.open : data.open} unavailable={zoom === 'weeks' ? span.data!.unavailable : data.check.unavailable} pay={data.pay}
              weeks={{ ...(span.data?.weeks ?? {}), [week]: published ? 'published' : shifts.length ? 'draft' : 'empty' }} inWeek={d => d >= week && d <= addDays(week, 6)} onDay={go}
              onShift={s => { const mine = shifts.find(x => x.id === s.id); if (mine) openSheet({ k: 'shift', id: mine.id }); else go(s.start_time.slice(0, 10)) }} onEmpty={(id, d, at, area) => { if (d < week || d > addDays(week, 6)) { go(d); return } setSpot({ staff: id, first: data.people.find(p => p.id === id)?.first ?? '', day: d, ...at, area }) }} onPerson={id => openSheet({ k: 'person', id })} />
          </div>}
      </div>
      {editing && <ShiftPanel key={editing.id} shift={editing} wide={wide} fill={grid} start={edit?.who ? 'who' : words === editing.id ? 'words' : undefined} fresh={edit?.fresh} shop={hoursShown([editing.start_time.slice(0, 10)], shifts.filter(s => s.id !== editing.id), data.needs)} data={lined} shifts={shifts} breaches={breaches} week={days} site={site} areas={areas} usual={usual} tools={tools} undo={past.undo} onLive={setLive} onChange={onChange} onSettle={settle} onEveryWeek={people.find(p => p.id === editing.staff_member_id)?.gone ? null : () => openSheet({ k: 'pattern', id: editing.staff_member_id })} onClose={close} />}
      {/* The timecard stands beside the week; a shift opened from the week takes its place until it is put away. */}
      {side && !editing && <aside aria-label="Timecard" style={{ width: 540, flexShrink: 0, minHeight: 0, overflowY: 'auto', boxSizing: 'border-box', padding: '10px 10px 84px', borderLeft: '1px solid var(--team-line, var(--divider, rgba(232,237,231,.14)))', background: 'var(--bg-base, #0D0D14)', color: L.text }}>{side}</aside>}
      </div>
      {spot && <QuickAdd at={spot} usual={usual} why={chipWhy} onType={t => { const n = data.needs.find(x => x.date === spot.day)?.hours, got = readTyped(t, { shop: n?.length ? { from: n[0].hour * 60, to: n[n.length - 1].hour * 60 + 60 } : null }); if (!got.ok) return got.why; put(spot.staff, spot.day, got.from, got.to, got.brk ?? usualBreak(got.to - got.from, shifts, award), spot.area, false); return null }} onClose={() => setSpot(null)} onPick={u => { const c = chip(spot, u); put(spot.staff, spot.day, c.from, c.to, u.break_minutes, spot.area, false) }} onDraw={() => { const s = spot; setSpot(null); from(s.staff, s.day, s.area) }} />}
      {!grid && foot}
      </div>
      {openDay && dayOpen.length > 0 && !openShift && <OwnerSheet title={`${dayOpen.length} open ${dayOpen.length === 1 ? 'shift' : 'shifts'}, ${dayShort(openDay)}`} onClose={() => setOpenDay(null)}>
        <div data-testid="roster-open-list" data-day={openDay} style={{ display: 'grid', gap: 6, marginTop: 10 }}>{dayOpen.map(o => <button key={o.id} type="button" data-shift-id={o.id} onClick={() => setOpenId(o.id)} style={{ ...btn(), minHeight: 44, justifyContent: 'space-between', width: '100%', gap: 12 }}><b>{timesOf({ start_time: o.start, end_time: o.end })}</b><span style={{ fontWeight: 400 }}>{[o.role, o.asked ? `${o.asked} asked for it` : 'Nobody has asked yet'].filter(Boolean).join('. ')}</span></button>)}</div>
      </OwnerSheet>}
      {openShift && (data.owner && !tools.dirty ? <CoverSheet id={openShift.id} venue={venue} onClose={() => setOpenId(null)} onChanged={async () => onReload('roster')} /> : <OwnerSheet title={`Open shift, ${dayShort(openShift.start.slice(0, 10))}`} onClose={() => setOpenId(null)}><p style={{ fontSize: 15.5, lineHeight: 1.5 }}>{timesOf({ start_time: openShift.start, end_time: openShift.end })}{openShift.role ? `, ${openShift.role}` : ''}. {openShift.asked ? `${openShift.asked} asked for it.` : 'Nobody has asked for it yet.'}</p><p style={{ fontSize: 15, lineHeight: 1.5, color: L.muted }}>{data.owner ? 'You have changes that are not saved. Save the draft first, then fill this one, so neither is lost.' : 'The owner decides who gets an open shift.'}</p></OwnerSheet>)}
      {on && <ScheduleSheets sheet={on} set={s => (s ? openSheet(s) : setOn(null))} data={lined} days={days} day={zoom === 'day' || !wide ? day : days.includes(data.today) ? data.today : days[0]} shifts={shifts} breaches={breaches} site={site} tools={tools} hours={id => rows.find(r => r.p.id === id)?.hours ?? weekHours(id, week, [...shifts.filter(s => !s.absent), ...data.check.near])} onChange={onChange} onAdd={(id, d) => from(id, d, null)} onReload={onReload} />}
      {sheet === 'open' && <OpenShiftSheet today={data.today} onClose={() => setSheet(null)} onDone={msg => { setSheet(null); onSaid(msg); onReload('wants') }} />}
      {sheet === 'view' && <OwnerSheet title="What to show" onClose={() => setSheet(null)}>
        <label style={{ display: 'block', fontSize: 15, marginTop: 8 }}>Put people together by<select value={view.group} onChange={e => change({ group: e.target.value as View['group'] })} style={pickStyle}><option value="none">Nothing, one list</option><option value="job">Job</option><option value="area">Area</option></select></label>
        <label style={{ display: 'block', fontSize: 15, marginTop: 8 }}>Order<select value={['start', 'name', 'under'].includes(view.sort) ? view.sort : 'start'} onChange={e => change({ sort: e.target.value as SortBy, down: false })} style={pickStyle}><option value="start">Who starts first</option><option value="name">Name</option><option value="under">Furthest under their hours</option></select></label>
        {([['area', 'Only this area', known.map(a => [a.id, a.name])], ['job', 'Only this job', jobs.map(j => [j, j])], ['person', 'Only this person', people.map(p => [p.id, p.name])]] as Array<[keyof Pick3, string, string[][]]>).map(([k, t, xs]) => xs.length > 0 && <label key={k} style={{ display: 'block', fontSize: 15, marginTop: 8 }}>{t}<select value={pick[k]} onChange={e => setPick(p => ({ ...p, [k]: e.target.value }))} style={pickStyle}><option value="">Everyone</option>{xs.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>)}
        <p style={{ fontSize: 15, margin: '14px 0 0', fontWeight: 600 }}>Beside each name</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>{(Object.keys(COLS) as Col[]).filter(c => (c !== 'phone' || data.owner) && (c !== 'cost' || data.pay)).map(c => { const on = view.cols.includes(c); return <button key={c} type="button" data-testid="roster-column-toggle" data-col={c} aria-pressed={on} onClick={() => change({ cols: on ? view.cols.filter(x => x !== c) : (Object.keys(COLS) as Col[]).filter(x => x === c || view.cols.includes(x)) })} style={{ ...btn(on), minHeight: 52, justifyContent: 'flex-start', textAlign: 'left', padding: '6px 12px' }}><span>{on ? '✓ ' : ''}{COLS[c].label}<span style={{ display: 'block', fontSize: 13, fontWeight: 400, opacity: .85 }}>{COLS[c].help}</span></span></button> })}</div>
        {wide && <label style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, fontSize: 15.5 }}><input type="checkbox" checked={view.close} onChange={e => change({ close: e.target.checked })} style={{ width: 24, height: 24, accentColor: '#2D5240' }} /><span>Wide hours in the week<span style={{ display: 'block', fontSize: 14, color: L.muted }}>Scroll sideways through the week, hour by hour</span></span></label>}
      </OwnerSheet>}
      {ticked.length > 1 && grid && <ManyBar people={ticked} days={days} today={data.today} shifts={shifts} site={site} owner={data.owner} tools={tools} onChange={(next, said, added) => { onChange(next, said); settle(added) }} onClear={() => setPicked(new Set())} />}
      <RosterStrip look={look} inline={!wide} counts={counts} only={only} onOnly={setOnly} onOpen={() => { if (!grid) keep('week', { ...view, close: false }); setTimeout(() => document.querySelector('[data-week-grid]')?.scrollTo({ top: 0 }), 60) }} onShort={() => { setCover(null); openTab('cover') }} hours={money.hours} wages={money.wages} target={wageTarget} tabs={drawerNow} ask={pull} onTab={setTab} />
      {!wide && cover && <OwnerSheet title="Who can come" onClose={() => setCover(null)}>{coverTab(true)}</OwnerSheet>}
      {menu && menuNow && <GridMenu kind={menu.m.k} title={menuNow.title} x={menu.at.x} y={menu.at.y} items={menuNow.items} onClose={() => setMenu(null)} />}
      {card && cardRow && !menu && <PersonCard x={cardRow} at={card.at} pinned={card.pinned} data={data} days={days} shifts={shifts} phone={phones ? phones[card.id] ?? null : undefined} bid={bid} onClose={() => setCard(null)} />}
      {leaveFor && <LeaveForm people={data.people.filter(p => leaveFor.ids.includes(p.id))} day={leaveFor.day} hours={leaveFor.hours} owner={data.owner} tools={tools} onClose={() => setLeaveFor(null)} />}
    </section>
  )
}
