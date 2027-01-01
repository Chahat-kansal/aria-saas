'use client'
import dynamic from 'next/dynamic'
import { saveFetch } from '@/lib/api/save-fetch'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react'
import type { ShiftEntry, RosterSummary } from '@/lib/staff/roster'
import type { PricedDay } from '@/lib/staff/roster-price'
import { publishedWords } from '@/lib/staff/published-words'
import { keepSite, recallSite } from '@/lib/staff/last-site'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { shiftWeek, venueMonday, venueToday, weekDatesFrom } from '@/lib/staff/schedule-week'
import { clashesWithAvailability, finishDay, moveShiftTime, naiveWall, shiftWeekday, templateShifts, unavailableWindow, usableShifts, type AvailabilityRow } from '@/lib/staff/roster-shape'
import RosterTyped from '@/components/staff/RosterTyped'
import WeekOutlook from '@/components/staff/WeekOutlook'
import Schedule from '@/components/staff/Schedule'
import { HistorySheet } from '@/components/staff/RosterSheets'
import { OwnerSheet } from '@/components/staff/NeedsYou'
import { btn } from '@/components/staff/hr-ui'
import { awayWord } from '@/lib/staff/dayline'
import type { DayLineData } from '@/lib/staff/dayline-load'
import AriaBuilt from '@/components/staff/AriaBuilt'
import type { DraftExtras } from '@/components/staff/RosterDraftPanel'
import RosterGrid from '@/components/staff/RosterGrid'
import RosterBar, { type BarBase, type MenuItem } from '@/components/staff/RosterBar'
import RosterStrip, { type DrawerTab } from '@/components/staff/RosterStrip'
import { WIDE } from '@/components/staff/DayLine'
import { readLook, type Look } from '@/lib/staff/schedule-look'
import ShiftPanel from '@/components/staff/ShiftPanel'
import { mealMinutesNeeded } from '@/lib/staff/award-rules'
import { carryOver, othersChanged, sameWeek } from '@/lib/staff/schedule-moves'
import type { Opening } from '@/lib/staff/scheduler'
import { openAfter } from '@/lib/staff/open-on-screen'
import { newLine, toShift, usualBreak, usualLength, usualShifts } from '@/lib/staff/shift-line'
import WageSummary from '@/components/staff/WageSummary'
import { planWeek, type SalesPlan } from '@/lib/staff/sales-plan'
import SalesPlanDrawer from '@/components/staff/SalesPlanDrawer'
import RosterPriceCard from '@/components/staff/RosterPriceCard'
import RosterRuleCheck, { type RuleBreach } from '@/components/staff/RosterRuleCheck'

// TEAM-7 — neither is on screen as the week opens, and the draft panel's chart library alone was about 400 kB of script read before the first
// shift could be drawn. They are fetched as soon as the grid is up, so a press on Build finds its panel here.
const draftPanel = () => import('@/components/staff/RosterDraftPanel'), timecard = () => import('@/components/staff/Timecard')
const wait = () => <p role="status" style={{ fontSize: 14.5, margin: 0, padding: 12 }}>Opening…</p>
const RosterDraftPanel = dynamic(draftPanel, { ssr: false, loading: wait }), Timecard = dynamic(() => timecard().then(m => m.Timecard), { ssr: false, loading: wait })

interface StaffMember { id: string; first_name: string; last_name: string; position: string; color: string; employment_type: string }
interface AreaOption { id: string; name: string }
interface LeaveRecord { staff_member_id: string; start_date: string; end_date: string; leave_type: string }

// FIX-ROUND-5 P2 sibling sweep — was local time rendered as a UTC date: before ~10–11 am on an
// Australian Monday it returned the PREVIOUS week's Monday. Now the venue's Monday (lib/staff/schedule-week).
function getMondayOfWeek(d: Date, tz?: string | null): string {
  return venueMonday(tz, d)
}

function addWeeks(weekStart: string, n: number): string {
  return shiftWeek(weekStart, n)
}

interface RosterAnswer { roster?: unknown; published?: boolean; waiting?: unknown; shifts?: ShiftEntry[]; summary?: RosterSummary; skipped_note?: string | null; outlet_id?: string | null; sites?: Array<{ id: string; name: string }> }

const EMPTY_SUMMARY: RosterSummary = { total_hours: 0, total_cost_cents: 0, by_day: {}, by_staff: {}, conflicts: [] }

export default function RosterPage() {
  const { business } = useBusinessContext()
  const venueTz = (business as unknown as { timezone?: string | null } | null)?.timezone ?? null
  const [weekStart, setWeekStart] = useState(() => getMondayOfWeek(new Date(), venueTz))
  // TEAM-3 — which site's week this is. null until the server says; with one site the picker is not shown.
  const [site, setSite] = useState<string | null>(null)
  const [sites, setSites] = useState<Array<{ id: string; name: string }>>([])
  const [linked, setLinked] = useState(false)
  // SPEED-2 — a shop with two sites opened its week without a site, was told which one, and read everything again. The site last looked at is asked for first.
  const recalled = useRef<string | null>(null)
  useEffect(() => { const q = new URLSearchParams(window.location.search), w = q.get('week'); if (q.get('site')) setSite(q.get('site')); else if ((recalled.current = recallSite(business?.id))) setSite(recalled.current); if (w && /^\d{4}-\d{2}-\d{2}$/.test(w)) setWeekStart(venueMonday('UTC', new Date(w + 'T12:00:00Z'))); setLinked(true) }, [])   // eslint-disable-line react-hooks/exhaustive-deps -- once, as the page opens
  const [shifts, setShifts] = useState<ShiftEntry[]>([]), shiftsNow = useRef(shifts); shiftsNow.current = shifts
  const [summary, setSummary] = useState<RosterSummary>(EMPTY_SUMMARY)
  const [staff, setStaff] = useState<StaffMember[]>([])
  const [areas, setAreas] = useState<AreaOption[]>([])
  const [loading, setLoading] = useState(true), [staffIn, setStaffIn] = useState(false)
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isPublishing, setIsPublishing] = useState(false)
  // TEAM-5 — what staff can see of this week, and whether the owner has saved changes they can't see yet.
  const [seen, setSeen] = useState<{ published: boolean; waiting: boolean; saved: boolean }>({ published: false, waiting: false, saved: false })
  const [isGenerating, setIsGenerating] = useState(false)
  const [drafting, setDrafting] = useState(false), [extras, setExtras] = useState<DraftExtras | null>(null)
  const [aiReasoning, setAiReasoning] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [availability, setAvailability] = useState<Array<AvailabilityRow & { staff_name: string | null }>>([])
  const [leave, setLeave] = useState<LeaveRecord[]>([])
  const [templates, setTemplates] = useState<Array<{ id: string; name: string; shifts: ShiftEntry[] }>>([])
  const [templateName, setTemplateName] = useState('')
  const [conflicts, setConflicts] = useState<string[]>([])
  const [history, setHistory] = useState(false)
  const [loadNote, setLoadNote] = useState<string | null>(null), [loadFailed, setLoadFailed] = useState(false)
  const [line, setLine] = useState<DayLineData | null>(null), [lineFailed, setLineFailed] = useState(false)
  // M23 — read through the one cache: after a save on any screen this page reads again, and hours changed in Settings are
  // here when the owner comes back. Edits not yet saved are never read over (`dirty`, looked at when the answer lands).
  const read = useReader()
  const dirty = useRef(false); dirty.current = isDirty
  // TEAM-7 — counts every edit and save, so a read that set off before one of them never puts the older week back.
  const turn = useRef(0)
  /** Counts edits only, so a save can tell an edit made since from another save. */
  const edits = useRef(0)
  /** Saves go one at a time, in the order they were asked for: a Redo pressed while its Undo was still being stored used to be lost. */
  const saves = useRef<Promise<unknown>>(Promise.resolve()), posts = useRef<Promise<unknown>>(Promise.resolve())
  /** The week just before and just after Aria last built it. */
  const built = useRef<{ was: ShiftEntry[]; now: ShiftEntry[] | null; /** The open shifts that go with each. */ openWas?: Opening[]; openNow?: Opening[] } | null>(null), store = useRef<(list: ShiftEntry[]) => Promise<boolean>>(async () => false)
  // TEAM-6 — every edit is a step that can be taken back, until the week is read again. `savedAs` is the week as last saved: undone back to it, there is nothing to save.
  const [steps, setSteps] = useState<{ back: ShiftEntry[][]; on: ShiftEntry[][] }>({ back: [], on: [] }), savedAs = useRef<ShiftEntry[] | null>(null), forget = () => setSteps({ back: [], on: [] })
  const edit = useCallback((next: ShiftEntry[]) => { const was = shiftsNow.current; turn.current++; edits.current++; dirty.current = true; setSteps(v => ({ back: [...v.back, was].slice(-60), on: [] })); shiftsNow.current = next; setShifts(next); setIsDirty(true) }, [])
  const patchShift = useCallback((id: string, patch: Partial<ShiftEntry>) => { const next = shiftsNow.current.map(x => (x.id === id ? { ...x, ...patch } : x)); if (savedAs.current === shiftsNow.current) savedAs.current = next; shiftsNow.current = next; setShifts(next) }, [])
  /** A save brought in somebody else's change: every step kept for Undo takes it in, so undoing never removes it. */
  const heard = (sent: ShiftEntry[], saved: ShiftEntry[]) => {
    if (!othersChanged(sent, saved)) return
    const was = new Map<ShiftEntry[], ShiftEntry[]>(), on = (l: ShiftEntry[]) => { if (!was.has(l)) was.set(l, carryOver(sent, l, saved)); return was.get(l)! }
    if (built.current) built.current = { ...built.current, was: on(built.current.was), now: built.current.now && on(built.current.now) }
    setSteps(v => ({ back: v.back.map(on), on: v.on.map(on) }))
  }
  /** Makes the open shifts Aria's build left exactly these. null = it could not be done, and that has been said. */
  const openings = useRef<(list: Opening[]) => Promise<{ made: number; before: Opening[] } | null>>(async () => null)
  const jump = useCallback((from: 'back' | 'on') => {
    const to = steps[from][steps[from].length - 1]; if (!to) return
    const here = shiftsNow.current, other = from === 'back' ? 'on' : 'back'
    setSteps({ ...steps, [from]: steps[from].slice(0, -1), [other]: [...steps[other], here] } as typeof steps); turn.current++; edits.current++; shiftsNow.current = to; setShifts(to); setIsDirty(to !== savedAs.current); setToast(null)
    // A build was stored as it landed, so taking it back, or bringing it back, is stored too. Every other step waits for Save draft.
    const b = built.current; if (b && from === 'back' && to === b.was) { b.now = here; void store.current(to); if (b.openWas) void openings.current(b.openWas) } else if (b && from === 'on' && to === b.now) { b.was = here; void store.current(to); if (b.openNow) void openings.current(b.openNow) }
  }, [steps])
  const undo = steps.back.length && !isGenerating ? () => jump('back') : null, redo = steps.on.length && !isGenerating ? () => jump('on') : null
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null, typing = !!t?.closest('textarea, [contenteditable=true], input:not([type=time]):not([type=checkbox]):not([type=date])'), key = e.key.toLowerCase()
      if (!(e.ctrlKey || e.metaKey) || e.altKey || typing) return
      if (key === 'z' && !e.shiftKey && steps.back.length) { e.preventDefault(); jump('back') } else if (((key === 'z' && e.shiftKey) || key === 'y') && steps.on.length) { e.preventDefault(); jump('on') }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [steps, jump])
  /** The open shifts Aria's list is being made into, until that is stored: a read that set off before then does not put the old ones back on screen. */
  const held = useRef<{ week: string; list: Opening[] } | null>(null), lineKey = useRef('')
  // TEAM-7 — in two answers. The first is everything the grid draws. What each hour needs reads weeks of sales and took most of the wait, so it follows.
  const loadLine = useCallback(async () => {
    const url = `/api/staff/roster/dayline?week_start=${weekStart}${site ? `&outlet_id=${site}` : ''}`, now = () => lineKey.current === url
    lineKey.current = url
    try {
      const d = await read<DayLineData>(url + '&part=grid', { what: 'the day line', quiet: true }); if (!now()) return
      const h = held.current
      // Read again, the needs already on screen stay until the new ones are here.
      setLine(v => ({ ...d, ...(h?.week === d.week ? { open: openAfter(d.open, h.list) } : {}), ...(v && v.week === d.week && !v.needs_waiting ? { needs: v.needs, needs_waiting: false, check: { ...d.check, shortest_hours: v.check.shortest_hours } } : {}) })); setLineFailed(false)
    } catch { if (now()) setLineFailed(true); return }
    // Not worked out is said as not known, as before; the week itself is still right.
    const n = await read<{ needs: DayLineData['needs']; shortest_hours: number | null }>(url + '&part=needs', { what: 'what each hour needs', quiet: true }).catch(() => null)
    if (now()) setLine(v => v && { ...v, ...(n ? { needs: n.needs, check: { ...v.check, shortest_hours: n.shortest_hours } } : {}), needs_waiting: false })
  }, [weekStart, site, read])
  useEffect(() => { setLine(null); setLineFailed(false); if (linked) void loadLine() }, [loadLine, linked])
  const isOwner = line?.owner === true
  // The full member list is the owner's. A manager who may edit the roster gets names and jobs from Day line, so the shift form and grid are not empty.
  useEffect(() => { if (line && !line.owner) setStaff(prev => (prev.length ? prev : line.people.map(p => ({ id: p.id, first_name: p.name.split(' ')[0], last_name: p.name.split(' ').slice(1).join(' '), position: p.job, color: p.color ?? '#6366f1', employment_type: '' })))) }, [line, staff.length])
  const [breaches, setBreaches] = useState<RuleBreach[]>([]), [targetPct, setTargetPct] = useState<number | null>(null), [asking, setAsking] = useState(false), onChecked = useCallback((b: RuleBreach[], pct: number | null) => { setBreaches(b); setTargetPct(pct) }, [])
  // TEAM-7 — sent here from a timecard: that person's row is brought into sight. Undone when another week opens is not needed; it is only a ring.
  const [focus, setFocus] = useState<string | null>(null), [split, setSplit] = useState(false); useEffect(() => { const q = new URLSearchParams(window.location.search); setFocus(q.get('person') ?? q.get('staff')); setSplit(q.get('split') === '1') }, [])
  /** The timecard beside the roster: the address keeps the person, the week and that it is open. */
  const beside = (who: string, w: string, open = true) => { if (w !== weekStart && !openWeek(w)) return; setFocus(who); setSplit(open); window.history.replaceState(null, '', `/dashboard/staff/roster?week=${w}&person=${who}${open ? '&split=1' : ''}`) }
  // MB1 P5 — the draft as it stood when the cost card was first shown for this week. A save/publish
  // of a CHANGED draft records before/after cost (audit row, no savings figure — MB18).
  const priceBaseline = useRef<{ week: string; shifts: ShiftEntry[]; shown_at: string } | null>(null)
  const [pricedDays, setPricedDays] = useState<PricedDay[] | null>(null)
  const onPriced = useCallback((_card: unknown, priced: ShiftEntry[], days: PricedDay[]) => {
    setPricedDays(days)
    if (priceBaseline.current && priceBaseline.current.week === weekStart) return
    priceBaseline.current = { week: weekStart, shifts: priced, shown_at: new Date().toISOString() }
  }, [weekStart])
  const recordPriceEdit = (trigger: 'save' | 'publish', after: ShiftEntry[]) => {
    const base = priceBaseline.current
    if (!base || base.week !== weekStart) return
    priceBaseline.current = { week: weekStart, shifts: after, shown_at: new Date().toISOString() }
    void saveFetch('/api/staff/roster/price/ledger', {
      inline: true, alone: true, // audit record only — never blocks the save
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ week_start: weekStart, shown_at: base.shown_at, trigger, before_shifts: base.shifts, after_shifts: after }),
    })
  }

  const weekDays = useMemo(() => weekDatesFrom(weekStart), [weekStart])
  /** Another week. Changes that are not saved would be lost, so it asks; false = the owner stayed. */
  const openWeek = (m: string): boolean => { if (dirty.current && !confirm('This week has changes you have not saved. Leave them?')) return false; setWeekStart(m); return true }

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(null), Math.max(3000, msg.length * 70)) }

  // Load roster + staff when week changes
  const loadWeek = useCallback(async (again = false) => {
    // `again`: reading behind what is on screen, so nothing blinks and what Aria said about the draft stays.
    if (!again) {
      setLoading(true)
      setIsDirty(false)
      setAiReasoning(null)
      setLoadNote(null)
      setConflicts([])
      setExtras(null)
      setPricedDays(null)
    }
    const from = turn.current
    try {
      type Areas = { areas?: AreaOption[] }
      let rosterRead = true
      const [rosterData, areasData] = await Promise.all([
        read<RosterAnswer>(`/api/staff/roster?week_start=${weekStart}${site ? `&outlet_id=${site}` : ''}`, { what: 'this week’s roster', quiet: true }).catch((): RosterAnswer => { rosterRead = false; return {} }),
        read<Areas>('/api/staff/areas', { what: 'your areas', quiet: true }).catch((): Areas => ({})),
      ])
      if (again && (dirty.current || turn.current !== from || !rosterRead)) return   // someone started editing, or the line dropped: keep what is here
      // The site remembered from last time is closed, or is another shop's: forget it and let the server say, as before.
      if (!rosterRead && site && recalled.current === site) { recalled.current = null; keepSite(business?.id, null); setSite(null); return }
      setSites(rosterData.sites ?? [])
      if (rosterRead) keepSite(business?.id, (rosterData.sites ?? []).length > 1 ? site ?? rosterData.outlet_id ?? null : null)
      if (!site && (rosterData.sites ?? []).length > 1 && rosterData.outlet_id) { setSite(rosterData.outlet_id); return }   // loads again, for that site by name
      // ROSTER-ONE — an unread roster is not an empty one: say so before anyone builds over it.
      setLoadNote(rosterRead ? rosterData.skipped_note ?? null : 'This week\'s roster could not be loaded. Reload the page before you change anything.')
      const next = usableShifts(rosterData.shifts, venueTz).shifts
      { const same = again && JSON.stringify(shiftsNow.current) === JSON.stringify(next); if (!same) { setShifts(next); if (!again || !sameWeek(shiftsNow.current, next)) forget() } savedAs.current = same ? shiftsNow.current : next }   // the same week is not priced and checked again, and reading our own save back does not take Undo away
      setSeen({ published: rosterData.published === true, waiting: !!rosterData.waiting, saved: !!rosterData.roster })
      setLoadFailed(!rosterRead)
      setSummary(rosterData.summary ?? EMPTY_SUMMARY)
      if (areasData.areas || !again) setAreas(areasData.areas ?? [])
    } catch {
      // TEAM-5 — a failed read used to be swallowed here, and the page showed an empty week.
      setShifts([]); setSummary(EMPTY_SUMMARY); setSeen({ published: false, waiting: false, saved: false }); setLoadFailed(true)
      setLoadNote('This week\'s roster could not be loaded. Reload the page before you change anything.')
    }
    setLoading(false)
    // TEAM-7 — the grid has its people from Day line. This list is for the plain grid, when that could not be read, so nothing waits for it.
    // The owner's list; a manager is refused it and gets names from Day line, so that is not an error to show.
    void read<{ members?: StaffMember[] }>('/api/staff/members?status=active&limit=100', { what: 'your team', quiet: true }).catch((): { members?: StaffMember[] } => ({}))
      .then(d => { if (d.members || !again) setStaff((d.members ?? []).map(m => ({ ...m, color: m.color ?? '#6366f1' }))); setStaffIn(true) })
    // Load availability, leave, and templates in parallel (non-blocking)
    const weekEndStr = weekDatesFrom(weekStart)[6]
    Promise.all([
      read<{ availability?: Array<AvailabilityRow & { staff_name: string | null }> }>('/api/staff/availability', { what: 'who can work when', quiet: true }).then(d => setAvailability(d.availability ?? [])),
      read<{ templates?: Array<{ id: string; name: string; shifts: ShiftEntry[] }> }>('/api/staff/roster/templates', { what: 'your templates', quiet: true }).then(d => setTemplates(d.templates ?? [])),
      read<{ leave?: unknown[] }>('/api/staff/leave?status=approved', { what: 'approved leave', quiet: true }).then(d => {
        // ROSTER-ONE — the leave route answers staff_id; this page and the grid read staff_member_id, so no
        // approved leave ever showed here.
        const filtered = ((d.leave ?? []) as Array<LeaveRecord & { staff_id?: string }>).map(l => ({ ...l, staff_member_id: l.staff_member_id ?? l.staff_id ?? '' })).filter(
          (l: LeaveRecord) => l.start_date <= weekEndStr && l.end_date >= weekStart
        )
        setLeave(filtered)
      }),
    ]).catch((e: { status?: number }) => {
      // A manager is refused some of these, which is not a fault. Anything else means a clash could be missed: say so.
      if (e?.status !== 401 && e?.status !== 403) setLoadNote(n => n ?? 'Leave, availability or templates could not be read just now, so a clash may not be marked.')
    })
  }, [weekStart, venueTz, site, read])

  useEffect(() => { if (linked) void loadWeek() }, [loadWeek, linked])
  useOnDataChanged(() => { if (!linked) return; void loadLine(); if (!dirty.current) void loadWeek(true) })

  // Update summary when shifts change
  useEffect(() => {
    if (!isDirty) return
    // Client-side summary approximation (server will recompute on save)
    const byDay: RosterSummary['by_day'] = {}
    const byStaff: RosterSummary['by_staff'] = {}
    for (const s of shifts.filter(x => !x.absent)) {
      const day = s.start_time.slice(0, 10)
      if (!byDay[day]) byDay[day] = { hours: 0, cost_cents: 0, shift_count: 0 }
      byDay[day].hours += s.hours
      byDay[day].cost_cents += s.cost_cents
      byDay[day].shift_count++
      if (!byStaff[s.staff_member_id]) byStaff[s.staff_member_id] = { hours: 0, cost_cents: 0, name: s.staff_name }
      byStaff[s.staff_member_id].hours += s.hours
      byStaff[s.staff_member_id].cost_cents += s.cost_cents
    }
    setSummary({
      total_hours: +shifts.filter(x => !x.absent).reduce((s, x) => s + x.hours, 0).toFixed(2),
      total_cost_cents: shifts.filter(x => !x.absent).reduce((s, x) => s + x.cost_cents, 0),
      by_day: byDay,
      by_staff: byStaff,
      conflicts: [],
    })
  }, [shifts, isDirty])


  const detectConflicts = useCallback((shiftList: ShiftEntry[]) => {
    const issues: string[] = []
    shiftList = shiftList.filter(s => !s.absent)
    shiftList.forEach(a => {
      shiftList.forEach(b => {
        if (a.id === b.id || a.staff_member_id !== b.staff_member_id) return
        const aStart = new Date(a.start_time).getTime(), aEnd = new Date(a.end_time).getTime()
        const bStart = new Date(b.start_time).getTime(), bEnd = new Date(b.end_time).getTime()
        if (aStart < bEnd && aEnd > bStart) {
          issues.push(`⚠ ${a.staff_name} is double-booked on ${dayWord(a.start_time)}`)
        }
      })
    })
    shiftList.forEach(s => {
      const clash = availability.some(a => a.staff_member_id === s.staff_member_id && clashesWithAvailability(a, s.start_time, s.end_time))
      if (clash) {
        issues.push(`⚠ ${s.staff_name} is unavailable on ${dayWord(s.start_time)}`)
      }
      const shiftDate = s.start_time.slice(0, 10)
      const onLeave = leave.find(l => l.staff_member_id === s.staff_member_id && shiftDate >= l.start_date && shiftDate <= l.end_date)
      if (onLeave) {
        issues.push(`⚠ ${s.staff_name} is ${awayWord(onLeave.leave_type, isOwner).toLowerCase()} on ${dayWord(s.start_time)}`)
      }
    })
    setConflicts([...new Set(issues)])
  }, [availability, leave, isOwner])

  // The plain grid (only when the schedule could not be read): a tap adds the shop's usual length from 9, and opens it.
  const [plainId, setPlainId] = useState<string | null>(null), plainShift = shifts.find(x => x.id === plainId) ?? null, usualFrom = useMemo(() => templates.flatMap(t => usableShifts(t.shifts, venueTz).shifts), [templates, venueTz])
  const addPlain = (staffId: string, day: string) => {
    const m = staff.find(x => x.id === staffId); if (!m) return
    const long = usualLength([...shifts, ...usualFrom]) ?? 360, x = toShift(newLine(day, 540, 540 + long, usualBreak(long, shifts, h => mealMinutesNeeded([], h))), { id: crypto.randomUUID(), staff_member_id: m.id, staff_name: `${m.first_name} ${m.last_name}`.trim(), staff_color: m.color, outlet_id: site, area_id: null, area_name: null, role: m.position || null, start_time: `${day}T09:00:00`, end_time: `${day}T10:00:00`, break_minutes: 0, hours: 0, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' })
    edit([...shifts, x]); setPlainId(x.id)
  }
  const plainData: DayLineData = {
    week: weekStart, today: venueToday(venueTz), timezone: venueTz ?? '', owner: isOwner, pay: false, open: [], needs: [],
    people: staff.map(m => ({ id: m.id, name: `${m.first_name} ${m.last_name}`.trim(), first: m.first_name, job: m.position || 'No job set', color: m.color, agreed: null, type: m.employment_type || null, wants: null, they_said: null, elsewhere_hours: 0 })),
    away: leave.map(l => ({ staff_id: l.staff_member_id, from: l.start_date, to: l.end_date, word: awayWord(l.leave_type, isOwner), asked: false })),
    check: { near: [], unavailable: availability, leave: leave.map(l => ({ staff_id: l.staff_member_id, start_date: l.start_date, end_date: l.end_date, status: 'approved' })), rest_hours: null, max_week_hours: null, shortest_hours: null },
  }

  const handleShiftDelete = (id: string) => {
    edit(shifts.filter(s => s.id !== id))
  }

  /** False = it did not save, and the reason is on screen. */
  const saveList = (shifts: ShiftEntry[]): Promise<boolean> => { const at = edits.current, p = saves.current.then(() => saveNow(shifts, at)); saves.current = p; return p }
  const saveNow = async (shifts: ShiftEntry[], sentAt: number): Promise<boolean> => {
    let done = false
    setIsSaving(true)
    try {
      const res = await saveFetch('/api/staff/roster', {
        inline: true,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week_start: weekStart, shifts, status: 'draft', outlet_id: site, base: savedAs.current ?? undefined }),   // TEAM-7 — the week as it was loaded, so nobody else's change is saved over
      })
      const data = await res.json() as { shifts?: ShiftEntry[]; summary?: RosterSummary; waiting?: boolean; error?: string; notice?: string | null }
      if (!res.ok) { showToast(data.error ?? 'Save failed — try again'); setIsSaving(false); return false }
      // TEAM-7 — a shift changed while the save was on its way is kept, and is still to be saved. It used to be put back without a word.
      const since = edits.current !== sentAt
      turn.current++
      if (data.shifts) { heard(shifts, data.shifts); const next = since ? carryOver(shifts, shiftsNow.current, data.shifts) : data.shifts; savedAs.current = data.shifts; shiftsNow.current = next; setShifts(next); setSummary(data.summary ?? EMPTY_SUMMARY) }
      recordPriceEdit('save', shifts)
      setIsDirty(since)
      setSeen(v => ({ ...v, saved: true, waiting: data.waiting === true }))
      showToast((data.notice ? data.notice + ' ' : '') + (data.waiting ? 'Saved. Staff still see the week as you published it. Publish to show them the changes.' : 'Roster saved as draft'))
      done = true
    } catch { showToast('Save failed — try again') }
    setIsSaving(false)
    return done
  }

  store.current = saveList
  openings.current = list => {
    const mine = { week: weekStart, list }; held.current = mine
    setLine(v => (v && v.week === weekStart ? { ...v, open: openAfter(v.open, list) } : v))   // on screen now, stored behind it
    const p = posts.current.then(() => postOpenings(list)).then(r => { if (held.current === mine) { held.current = null; if (!r) void loadLine() } return r })
    posts.current = p; return p
  }
  const postOpenings = async (list: Opening[]): Promise<{ made: number; before: Opening[] } | null> => {
    const r = await saveFetch('/api/staff/open-shifts/build', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week_start: weekStart, outlet_id: site, openings: list }) }).catch(() => null)
    if (!r?.ok) { showToast('The shifts are right, but the open shifts for the hours still short could not be changed.'); return null }
    return await r.json().catch(() => null) as { made: number; before: Opening[] } | null
  }
  const handleSave = () => saveList(shifts)

  /** Throw away saved changes staff have not seen, or take a published week back from them. Both read the week again. */
  const dropChanges = async () => {
    if (!confirm('Drop your changes and go back to the week your staff can see?')) return
    if ((await saveFetch(`/api/staff/roster?week_start=${weekStart}${site ? `&outlet_id=${site}` : ''}`, { method: 'DELETE' })).ok) { await loadWeek(); showToast('Back to the week your staff can see.') }
  }
  const takeBack = async () => {
    if (!confirm('Take this week back from your staff? They stop seeing it straight away, until you publish it again.')) return
    if ((await saveFetch('/api/staff/roster', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week_start: weekStart, shifts, status: 'draft', outlet_id: site, hide: true, base: savedAs.current ?? undefined }) })).ok) { await loadWeek(); showToast('Staff can’t see this week now.') }
  }
  const deleteTemplate = async (t: typeof templates[0]) => {
    if (!confirm(`Delete the template "${t.name}"? This can't be undone.`)) return
    if ((await saveFetch(`/api/staff/roster/templates?id=${t.id}`, { method: 'DELETE' })).ok) setTemplates(v => v.filter(x => x.id !== t.id))
  }

  const saveTemplate = async () => {
    if (!templateName.trim() || shifts.length === 0) return
    if (!(await saveFetch('/api/staff/roster/templates', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: templateName, shifts, week_start: weekStart, total_hours: summary.total_hours, total_cost_cents: summary.total_cost_cents }),
    })).ok) return
    setTemplateName('')
    showToast(`Template "${templateName}" saved`)
  }

  const loadTemplate = (template: typeof templates[0]) => {
    // ROSTER-ONE — also reads the old generator's templates ({ staff_id, date, start_time: '09:00' }), which
    // loaded as shifts with no time. Costs are worked out for the new dates when it is saved.
    const { shifts: usable, skipped } = templateShifts(template.shifts, venueTz)
    const mapped = usable.map((s: ShiftEntry, i: number) => {
      const dayOffset = shiftWeekday(s.start_time)
      const idx = dayOffset === 0 ? 6 : dayOffset - 1
      const targetDate = weekDays[idx] ?? weekDays[0]
      return { ...s, locked: false, absent: null, pattern: null, id: `tpl-${i}-${Date.now()}`, start_time: `${targetDate}T${s.start_time.slice(11, 16)}:00`, end_time: `${finishDay(targetDate, s.start_time.slice(11, 16), s.end_time.slice(11, 16))}T${s.end_time.slice(11, 16)}:00` }
    })
    edit(mapped); detectConflicts(mapped)
    showToast(`Loaded template: ${template.name}` + (skipped ? ` (${skipped} entries had no usable times)` : ''))
  }

  // TEAM-3 — each breach is said before publishing; the owner decides. TEAM-7 — said on the page, in a sheet, not in the browser's own box.
  const handlePublish = async () => {
    setAsking(false)
    setIsPublishing(true)
    await Promise.all([saves.current, posts.current])   // an Undo still being stored goes first
    try {
      const res = await saveFetch('/api/staff/roster/publish', {
        inline: true,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week_start: weekStart, shifts, outlet_id: site, base: savedAs.current ?? undefined }),
      })
      const data = await res.json() as { notified?: number; unchanged?: number; unreached?: string[]; removed?: Array<{ name: string; day: string }>; error?: string }
      // ROSTER-ONE — a refused publish said "Published! 0 staff notified."
      if (!res.ok) { showToast(data.error ?? 'Publish failed'); setIsPublishing(false); return }
      recordPriceEdit('publish', shifts)
      savedAs.current = shifts   // TEAM-7 — what staff now have is what the next save starts from
      showToast(publishedWords(data))
      setIsDirty(false)
      setSeen({ published: true, waiting: false, saved: true })
    } catch { showToast('Publish failed') }
    setIsPublishing(false)
  }

  const handleAIDraft = async (o: { min_cover: number; open_holidays: string[] }) => {
    // A draft is saved over the week, so never over one that could not be read.
    if (loadFailed) { showToast('This week could not be loaded, so nothing was drafted. Reload the page first.'); return }
    // ROSTER-ONE — the draft is saved straight away, so ask before it takes the place of what is here.
    // TEAM-7 — the asking is on the draft panel now, over its own button (`warn`), and one Undo takes the whole draft back.
    // A lock or a repeating shift set just now has to be saved for the draft to work around it.
    if (isDirty && shifts.some(s => s.locked || s.pattern) && !(await handleSave())) return
    setIsGenerating(true)
    setAiReasoning(null)
    await Promise.all([saves.current, posts.current])
    try {
      const res = await saveFetch('/api/staff/roster/ai-draft', {
        inline: true, alone: true, // the save below is the one that changes the week
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week_start: weekStart, outlet_id: site, ...o }),
      })
      const data = await res.json() as { shifts?: ShiftEntry[]; reasoning?: string; conflicts?: string[]; openings?: Opening[]; error?: string } & Partial<DraftExtras>
      if (res.ok) setExtras({ holidays: data.holidays ?? [], forecast: data.forecast ?? [] })
      if (!res.ok) { showToast(data.error ?? 'AI draft failed'); setIsGenerating(false); return }
      if (data.shifts && data.shifts.length > 0) {
        { const was = shiftsNow.current, next = data.shifts; turn.current++; edits.current++; built.current = { was, now: null }; setSteps(v => ({ back: [...v.back, was].slice(-60), on: [] })); shiftsNow.current = next; setShifts(next) }
        priceBaseline.current = null // a fresh AI draft is not an owner edit of the priced one
        setAiReasoning(data.reasoning ?? null)
        setConflicts(data.conflicts ?? [])
        setIsDirty(false)
        showToast(`Aria drafted ${data.shifts.length} shifts — review and edit before publishing`)
        // Auto-save so shifts appear in the grid immediately and persist
        try {
          const saveRes = await saveFetch('/api/staff/roster', {
            inline: true,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ week_start: weekStart, shifts: data.shifts, status: 'draft', outlet_id: site, base: savedAs.current ?? undefined }),
          })
          const saved = await saveRes.json() as { shifts?: ShiftEntry[]; summary?: RosterSummary; waiting?: boolean }
          if (saveRes.ok && saved.shifts) { setSeen(v => ({ ...v, saved: true, waiting: saved.waiting === true })); heard(data.shifts, saved.shifts); turn.current++; savedAs.current = saved.shifts; shiftsNow.current = saved.shifts; setShifts(saved.shifts); setSummary(saved.summary ?? EMPTY_SUMMARY)
            // TEAM-7 — every hour nobody could cover goes up as an open shift, once the build itself is safely stored.
            const up = await openings.current(data.openings ?? [])
            if (up) { if (built.current) { built.current.openWas = up.before; built.current.openNow = data.openings ?? [] } if (up.made) showToast(`Aria drafted ${data.shifts.length} shifts, and put up ${up.made} open ${up.made === 1 ? 'shift' : 'shifts'} for the hours nobody could cover. Staff see them once you publish.`) }
          }
          else { setIsDirty(true); showToast('Drafted, but not saved yet. Press Save draft.') }
        } catch { setIsDirty(true); showToast('Drafted, but not saved yet. Press Save draft.') }
      } else {
        alert([data.reasoning, ...(data.conflicts ?? [])].filter(Boolean).join('\n') || 'Aria could not generate a roster — make sure staff members are added first.')
      }
    } catch { showToast('AI draft failed') }
    setIsGenerating(false)
  }

  // TEAM-3 — a time for each break that has none. It lands on screen unsaved, like any other edit.
  const handlePlanBreaks = async () => {
    const res = await saveFetch('/api/staff/roster/breaks', { alone: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shifts, outlet_id: site }) })
    if (!res.ok) return
    const next = usableShifts((await res.json() as { shifts?: unknown }).shifts, venueTz).shifts, planned = next.filter(s => s.break_at && !shifts.find(x => x.id === s.id)?.break_at).length
    if (!planned) { showToast(shifts.some(s => s.break_minutes > 0) ? 'Every break already has a time.' : 'No shift this week has a break on it.'); return }
    edit(next); showToast(`${planned} ${planned === 1 ? 'break has' : 'breaks have'} a time now. Save the draft to keep ${planned === 1 ? 'it' : 'them'}.`)
  }

  // Was "Discard" on the Staff page. Nothing changes for staff until the week is saved.
  const handleClear = () => {
    if (!confirm(`Take all ${shifts.length} shifts off this week? Nothing changes for your team until you save.`)) return
    edit([]); setConflicts([]); showToast('The week is empty now. Undo brings it back. Save the draft to keep it that way.')
  }

  const handleCopyLastWeek = async () => {
    const prevWeek = addWeeks(weekStart, -1)
    try {
      const data = await read<RosterAnswer>(`/api/staff/roster?week_start=${prevWeek}${site ? `&outlet_id=${site}` : ''}`, { what: 'last week’s roster', quiet: true })
      const prevShifts = usableShifts(data.shifts, venueTz).shifts
      if (!prevShifts.length) { showToast('No roster found for last week'); return }
      // Shift dates forward by 7 days
      const copied = prevShifts.map(s => ({
        ...s,
        id: crypto.randomUUID(),
        start_time: moveShiftTime(s.start_time, 7, venueTz),
        end_time: moveShiftTime(s.end_time, 7, venueTz),
        ai_generated: false,
        confirmed_by_staff: false,
        status: 'scheduled' as const,
        locked: false, absent: null, pattern: null, declined_at: null, decline_reason: null,
      }))
      edit(copied)
      showToast(`Copied ${copied.length} shifts from last week`)
    } catch (e) { showToast((e as Error).message || 'Copy failed') }
  }

  // TEAM-7 — the look and the row height are the owner's, and are remembered on this device.
  const [look, setLook] = useState<Look>('board'), [roomy, setRoomy] = useState(false), [wide, setWide] = useState(false), [ask, setAsk] = useState<{ tab: string; n: number } | null>(null)
  useEffect(() => { try { const k = JSON.parse(localStorage.getItem('aria.roster.look') ?? '{}') as { look?: unknown; roomy?: unknown }; setLook(readLook(k.look)); setRoomy(k.roomy === true) } catch { /* the usual look */ } const m = window.matchMedia(`(min-width:${WIDE}px)`), f = () => setWide(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  const looks = (l: Look, r: boolean) => { setLook(l); setRoomy(r); try { localStorage.setItem('aria.roster.look', JSON.stringify({ look: l, roomy: r })) } catch { /* not kept */ } }
  // On a laptop the roster fills what is left of the window under the Team tabs, so the tool row, the day row and the strip never scroll away.
  const root = useRef<HTMLDivElement>(null), [fill, setFill] = useState<number | null>(null)
  useLayoutEffect(() => {
    if (!wide) { setFill(null); return }
    const f = () => { const el = root.current; if (el) setFill(Math.max(360, Math.floor(window.innerHeight - el.getBoundingClientRect().top - (el.closest('main')?.scrollTop ?? 0)))) }
    f(); window.addEventListener('resize', f); const o = new ResizeObserver(f), nav = root.current?.previousElementSibling; if (nav) o.observe(nav)
    return () => { window.removeEventListener('resize', f); o.disconnect() }
  }, [wide])
  const open = (tab: string) => setAsk(v => ({ tab, n: (v?.n ?? 0) + 1 }))
  const printHref = `/print/roster/${weekStart}${site ? `?site=${site}` : ''}`
  const moreItems: MenuItem[] = [
    { label: 'Roster rules', hint: 'Cover, rest, areas and breaks', href: '/dashboard/staff/rules' },
    ...(shifts.length > 0 ? [{ label: 'Plan break times', hint: 'A time for each break that has none', run: () => void handlePlanBreaks() }] : []),
    { label: 'Availability', hint: 'Who has said they can’t work, by day', run: () => open('avail') },
    { label: 'Type a roster', hint: 'Write it in words and Aria lays it out', run: () => open('type') },
    ...(seen.saved ? [{ label: 'Who changed it', run: () => setHistory(true) }] : []),
    ...(seen.waiting ? [{ label: 'Drop my changes', hint: 'Back to the week staff can see', run: () => void dropChanges() }] : []),
    ...(seen.published ? [{ label: 'Take it back from staff', hint: 'They stop seeing this week', run: () => void takeBack() }] : []),
    ...(shifts.length > 0 ? [{ label: 'Clear the week', run: handleClear }, { label: `Print ${seen.published ? 'what staff can see' : 'the saved roster'} for the wall`, href: printHref, out: true }] : []),
    { label: 'Roomy rows', hint: 'Taller rows, fewer people on a screen', on: roomy, run: () => looks(look, !roomy) },
    { label: 'Dark roster', hint: 'The roster in the app’s dark colours', on: look === 'dark', run: () => looks(look === 'dark' ? 'board' : 'dark', roomy) },
  ]
  const barBase: BarBase = {
    look, phone: !wide, weekStart, thisWeek: getMondayOfWeek(new Date(), venueTz), onWeek: openWeek, sites, site, onSite: id => { if (isDirty && !confirm('This week has changes you have not saved. Leave them?')) return; setSite(id) },
    known: !loading && !loadFailed, status: { dirty: isDirty, published: seen.published, waiting: seen.waiting, saved: seen.saved, count: shifts.length, saving: isSaving, publishing: isPublishing }, onSave: () => void handleSave(), onPublish: () => setAsking(true),
    drafting: isGenerating, draftOpen: drafting, onDraft: () => setDrafting(v => !v),
    copy: { onLastWeek: () => void handleCopyLastWeek(), templates: templates.map(t => ({ id: t.id, name: t.name, count: (t.shifts ?? []).length })), onLoad: id => { const t = templates.find(x => x.id === id); if (t) loadTemplate(t) }, onDelete: id => { const t = templates.find(x => x.id === id); if (t) void deleteTemplate(t) }, name: templateName, setName: setTemplateName, onSaveAs: () => void saveTemplate(), canSave: !!templateName.trim() && shifts.length > 0 },
    more: moreItems,
  }
  const drawn = !loadFailed && !lineFailed && !loading && !!line && line.week === weekStart
  // Not in the same breath as the first draw: reading that script held the week back from the screen.
  useEffect(() => { if (!drawn) return; const t = setTimeout(() => { void draftPanel().catch(() => undefined); void timecard().catch(() => undefined) }, 1500); return () => clearTimeout(t) }, [drawn])
  // TEAM-7 — the week's forecast and wage target are the sales plan's, worked out once, by the same code. Read after the roster is up, so opening it
  // costs nothing, and again only when the week, the site or the owner's target changes.
  const [plan, setPlan] = useState<SalesPlan | null>(null), seesPay = line?.pay === true
  useEffect(() => {
    if (!drawn || !seesPay) return
    let live = true
    const t = setTimeout(() => { read<SalesPlan>(`/api/staff/sales-plan?week=${weekStart}${site ? `&outlet_id=${site}` : ''}`, { what: 'the sales plan', quiet: true }).then(p => { if (live) setPlan(p) }).catch(() => undefined) }, 1200)
    return () => { live = false; clearTimeout(t) }
  }, [drawn, seesPay, weekStart, site, targetPct, read])
  const planned = plan && plan.week === weekStart && plan.money ? planWeek(plan, new Set(shifts.filter(s => !s.absent).map(s => s.start_time.slice(0, 10)))) : null
  // The cards that stood in a column under the schedule. On a laptop they are in the drawer over the strip; on a phone they are in the page as before.
  const tabs: DrawerTab[] = [
    { id: 'bad', label: 'Problems', n: breaches.length + conflicts.length, body: <>
      {/* Conflict warnings */}
      {conflicts.length > 0 && <div className="py-2" style={{ marginBottom: 8 }}>{conflicts.map((c, i) => <p key={i} className="text-sm" style={{ color: 'var(--team-bad, #F6A5A0)', margin: '2px 0' }}>{c}</p>)}</div>}
      {/* TEAM-3 — award and fatigue breaches in sentences, and the wage target, before Publish. Advisory: it never blocks. */}
      {shifts.length > 0 ? <>
        <RosterRuleCheck weekStart={weekStart} shifts={shifts} outletId={site} line={line} listed={drawn} plan={planned} onChecked={onChecked} />
        <a href={printHref} target="_blank" rel="noreferrer" style={{ display: 'inline-block', padding: '12px 0 0', fontSize: 14.5, color: 'var(--text-primary, #E8EDE7)' }}>Print {seen.published ? 'what staff can see' : 'the saved roster'} for the wall →</a>
      </> : <p style={{ fontSize: 14.5, color: 'var(--text-secondary, #A8B5A8)' }}>No shifts on this week yet, so there is nothing to check.</p>}
    </> },
    { id: 'money', label: 'Hours and wages', body: <>
      {!loading && !loadFailed && <SalesPlanDrawer week={weekStart} site={site} shifts={shifts} priced={shifts.length ? pricedDays : null} />}
      {!loading && !loadFailed && <WageSummary summary={summary} weekDays={weekDays} days={shifts.length ? pricedDays : null} />}
      {/* MB1 PRICED-ROSTER — advisory cost card before Publish (owner-only; never blocks publishing) */}
      {shifts.length > 0 && <div className="py-3"><RosterPriceCard weekStart={weekStart} shifts={shifts} onPriced={onPriced} /></div>}
      {(drawn || lineFailed) && <WeekOutlook weekStart={weekStart} />}
    </> },
    { id: 'type', label: 'Type it', body: !loading && !loadNote ? <RosterTyped weekStart={weekStart} outletId={site} shifts={shifts} onUse={next => { edit(next); detectConflicts(next); showToast('On the roster now, unsaved.') }} /> : <p style={{ fontSize: 14.5, color: 'var(--text-secondary, #A8B5A8)' }}>The week has to load before a roster can be typed.</p> },
    { id: 'avail', label: 'Availability', body: <div style={{ overflowX: 'auto' }}>
          <p className="text-xs font-semibold mb-2" style={{ color: 'var(--team-accent, #7FB897)' }}>Staff availability</p>
          {availability.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--text-secondary, rgba(255,255,255,0.62))' }}>No availability set. Staff can update their availability in the Staff Portal.</p>
          ) : (
            <table style={{ fontSize: 11, borderCollapse: 'collapse', minWidth: 400 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '3px 8px', color: 'var(--text-secondary, rgba(255,255,255,0.62))' }}>Staff</th>
                  {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => <th key={d} style={{ padding: '3px 8px', color: 'var(--text-secondary, rgba(255,255,255,0.62))' }}>{d}</th>)}
                </tr>
              </thead>
              <tbody>
                {[...new Set(availability.map(a => a.staff_member_id))].map(staffId => {
                  const staffAvail = availability.filter(a => a.staff_member_id === staffId)
                  const name = staffAvail[0]?.staff_name ?? 'Staff'
                  return (
                    <tr key={staffId}>
                      <td style={{ padding: '3px 8px', color: 'var(--text-primary, #E8EDE7)', fontWeight: 500 }}>{name}</td>
                      {[1,2,3,4,5,6,0].map(day => {
                        const a = staffAvail.find(av => av.available !== true && !av.specific_date && av.day_of_week === day)
                        const window = a ? unavailableWindow(a) : null
                        return (
                          <td key={day} style={{ padding: '3px 8px', textAlign: 'center' }}>
                            {!a ? <span style={{ color: 'var(--team-ok, #7FB897)' }}>✓</span> : <span style={{ color: 'var(--team-bad, #F6A5A0)' }}>✕{window ? ' ' + window : ''}</span>}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div> },
    { id: 'aria', label: 'Aria', body: !loading && !loadFailed && shifts.length > 0 ? <AriaBuilt week={weekStart} site={site} published={seen.published} /> : <p style={{ fontSize: 14.5, color: 'var(--text-secondary, #A8B5A8)' }}>Nothing built by Aria on this week yet. The star in the tool row drafts one.</p> },
  ]
  const money = { hours: loading || loadFailed ? null : summary.total_hours, wages: !line?.pay ? null : !shifts.length ? '$0 wages' : !pricedDays ? 'wages being worked out' : pricedDays.some(d => d.shift_count > 0 && d.cost_cents === null) ? 'wages unknown' : `$${Math.round(pricedDays.reduce((t, d) => t + (d.cost_cents ?? 0), 0) / 100).toLocaleString('en-AU')} wages` }
  const slot = drafting ? <div data-draft-panel className="px-3 md:px-4 py-3" style={wide ? { position: 'absolute', top: 44, left: 0, right: 0, zIndex: 25, maxHeight: '75%', overflow: 'auto', background: 'var(--team-card, #131A16)', borderBottom: '1px solid var(--divider, rgba(255,255,255,0.12))', boxShadow: '0 16px 40px rgba(0,0,0,.45)' } : undefined}><RosterDraftPanel weekStart={weekStart} hasShifts={shifts.length > 0} busy={isGenerating} extras={extras} warn={shifts.length > 0 ? `This takes the place of the ${shifts.length} ${shifts.length === 1 ? 'shift' : 'shifts'} on this week.${shifts.some(s => s.locked || s.absent || s.pattern) ? ' Locked shifts, repeating weeks and anyone marked absent stay as they are.' : ''}${seen.published ? ' Staff keep seeing the week as you published it until you publish again.' : ''} One Undo brings it all back.` : null} onDraft={o => void handleAIDraft(o)}
        onUseOlder={old => { const next = usableShifts(old, venueTz).shifts; edit(next); detectConflicts(next); showToast('The older draft is on the roster, unsaved.') }} /></div> : null

  return (
    <div ref={root} data-roster-page className="flex flex-col" style={{ background: 'var(--bg-base, #0d0d14)', color: 'var(--text-primary, #E8EDE7)', ...(wide ? { height: fill ?? '100%', overflow: 'hidden' } : { minHeight: '100%' }) }}>
      {/* TEAM-7 — the page title, the status sentence and the row of links are gone from the screen: the tool row carries them (see docs/aria/RUN-TEAM-7-ROSTER.md). */}
      <h1 style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap', margin: 0 }}>Roster</h1>

      {loadNote && (
        <div className="px-4 py-1 flex-shrink-0" role="status" style={{ background: 'rgba(245,158,11,0.12)', borderBottom: '1px solid rgba(245,158,11,0.25)' }}>
          <p role="alert" style={{ color: 'var(--team-warn, #F2C078)', fontSize: 14.5, margin: '2px 0' }}>{loadNote}{loadFailed && <button type="button" onClick={() => void loadWeek()} style={{ minHeight: 44, marginLeft: 12, padding: '0 14px', borderRadius: 10, border: '1px solid var(--team-line, rgba(242,192,120,.5))', background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>Try again</button>}</p>
        </div>
      )}

      {/* AI Reasoning banner */}
      {aiReasoning && (
        <div className="px-4 py-2 text-xs flex items-start gap-2 flex-shrink-0"
          style={{ background: 'rgba(127,184,151,0.1)', borderBottom: '1px solid rgba(127,184,151,0.25)', color: 'var(--team-accent, #9AD0B2)' }}>
          <span className="mt-0.5">✨</span>
          <span>{aiReasoning}</span>
          <button onClick={() => setAiReasoning(null)} className="ml-auto opacity-60 hover:opacity-100">✕</button>
        </div>
      )}

      {/* TEAM-5 — the one schedule. If what it needs cannot be read, the plain grid still shows the week and can change it. */}
      <div style={wide ? { position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } : { position: 'relative' }}>
        {drawn ? <Schedule data={line} week={weekStart} days={weekDays} site={site} venue={(business as unknown as { name?: string } | null)?.name ?? ''} shifts={shifts} breaches={breaches} tools={{ dirty: isDirty, published: seen.published, save: handleSave, reload: said => { void loadLine(); void loadWeek(); showToast(said) } }} areas={areas} published={seen.published}
          bar={barBase} drawer={tabs} ask={ask} money={money} slot={slot} look={look} roomy={roomy} saved={savedAs.current} priced={pricedDays} wageTarget={planned?.target_cents ?? null} side={split && wide && focus ? <Timecard key={focus + weekStart} staffId={focus} week={weekStart} onGo={beside} onClose={() => beside(focus, weekStart, false)} /> : null} bid={(business as unknown as { id?: string } | null)?.id ?? null} focus={focus}
          onChange={(next, said) => { edit(next); detectConflicts(next); if (said) showToast(said) }} onPatch={patchShift} templates={usualFrom} past={{ undo, redo }} onReload={what => { void loadLine(); if (what === 'roster') void loadWeek() }} onSaid={showToast} onWeek={openWeek} />
        : <>
          <RosterBar base={barBase} />
          {slot}
          <div style={wide ? { flex: 1, minHeight: 0, overflow: 'auto' } : undefined}>
            {!loadFailed && !lineFailed && <div aria-busy="true" aria-label="Loading the schedule" style={{ height: wide ? '100%' : 260, background: 'var(--bg-surface)' }} />}
            {/* The plain grid, only when the schedule above could not be read */}
            {lineFailed && !loading && !loadFailed && <div className="px-4 py-4">
        <p role="alert" style={{ fontSize: 14.5, margin: '0 0 10px' }}>Leave, open shifts and what each hour needs could not be read, so this is the plain week. You can still change it. <button type="button" onClick={() => void loadLine()} style={{ minHeight: 44, textDecoration: 'underline', background: 'none', border: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>Try again</button></p>
          <RosterGrid
            loading={loading || !staffIn}
            weekDays={weekDays}
            staff={staff.map(m => ({ id: m.id, name: `${m.first_name} ${m.last_name}`, position: m.position, color: m.color }))}
            shifts={shifts}
            leave={leave}
            owner={isOwner}
            availability={availability}
            onCellClick={addPlain}
            onShiftEdit={x => setPlainId(x.id)}
            onShiftDelete={handleShiftDelete}
            timezone={venueTz}
          />
            </div>}
          </div>
          <RosterStrip look={look} inline={!wide} counts={null} only={null} onOnly={() => undefined} hours={money.hours} wages={money.wages} tabs={tabs} ask={ask} />
        </>}
      </div>

      {asking && <OwnerSheet title={seen.published ? 'Publish the changes?' : `Publish ${shifts.length} ${shifts.length === 1 ? 'shift' : 'shifts'}?`} onClose={() => setAsking(false)}>
        {breaches.length > 0 && <><p style={{ fontSize: 15, fontWeight: 600, margin: '8px 0 4px' }}>{breaches.length} {breaches.length === 1 ? 'thing' : 'things'} to look at first</p>{breaches.slice(0, 6).map((b, i) => <p key={i} style={{ fontSize: 14.5, lineHeight: 1.45, margin: '6px 0', paddingLeft: 10, borderLeft: '3px solid var(--team-warn, #D9822B)' }}>{b.text}</p>)}{breaches.length > 6 && <p style={{ fontSize: 14.5, margin: '6px 0' }}>And {breaches.length - 6} more, in Problems.</p>}</>}
        <p style={{ fontSize: 15, lineHeight: 1.5 }}>Anyone whose shift is new or changed is told by email and SMS. That cannot be undone; you can only publish a newer version.</p>
        <div style={{ display: 'flex', gap: 8 }}><button type="button" onClick={() => setAsking(false)} style={{ ...btn(), flex: 1, minHeight: 48 }}>Not yet</button><button type="button" data-testid="publish-confirm" onClick={() => void handlePublish()} style={{ ...btn(true), flex: 1, minHeight: 48 }}>{breaches.length ? 'Publish anyway' : 'Publish'}</button></div>
      </OwnerSheet>}
      {history && <HistorySheet week={weekStart} site={site} onClose={() => setHistory(false)} />}

      {/* When the schedule's own read failed, the plain grid opens the same shift line, with only what this page knows. */}
      {lineFailed && plainShift && <ShiftPanel key={plainShift.id} shift={plainShift} wide={false} data={plainData} shifts={shifts} breaches={breaches} week={weekDays} site={site} areas={areas} usual={usualShifts([...shifts, ...usualFrom], 5)} tools={{ dirty: isDirty, published: seen.published, save: handleSave, reload: said => { void loadLine(); void loadWeek(); showToast(said) } }} shop={{ from: 6, to: 20 }} undo={undo} onLive={() => undefined} onChange={(next, said) => { edit(next); detectConflicts(next); if (said) showToast(said) }} onSettle={() => undefined} onEveryWeek={null} onClose={() => setPlainId(null)} />}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 px-4 py-2.5 rounded-xl text-sm font-medium z-50"
          style={{ background: '#2D5240', color: '#9AD0B2', boxShadow: '0 4px 20px rgba(0,0,0,0.4)' }}>
          {toast}
        </div>
      )}
    </div>
  )
}

/** "Monday", from the shift's own calendar date. */
function dayWord(start: string): string {
  return new Date(naiveWall(start).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' })
}

