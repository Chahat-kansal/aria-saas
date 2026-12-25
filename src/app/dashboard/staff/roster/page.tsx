'use client'
import { saveFetch } from '@/lib/api/save-fetch'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type { ShiftEntry, RosterSummary } from '@/lib/staff/roster'
import type { PricedDay } from '@/lib/staff/roster-price'
import { publishedWords } from '@/lib/staff/published-words'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { shiftWeek, venueMonday, venueToday, weekDatesFrom } from '@/lib/staff/schedule-week'
import { clashesWithAvailability, finishDay, moveShiftTime, naiveWall, shiftWeekday, templateShifts, unavailableWindow, usableShifts, type AvailabilityRow } from '@/lib/staff/roster-shape'
import RosterTyped from '@/components/staff/RosterTyped'
import WeekOutlook from '@/components/staff/WeekOutlook'
import Schedule from '@/components/staff/Schedule'
import { HistorySheet } from '@/components/staff/RosterSheets'
import { awayWord } from '@/lib/staff/dayline'
import type { DayLineData } from '@/lib/staff/dayline-load'
import AriaBuilt from '@/components/staff/AriaBuilt'
import RosterDraftPanel, { type DraftExtras } from '@/components/staff/RosterDraftPanel'
import RosterGrid from '@/components/staff/RosterGrid'
import RosterToolbar from '@/components/staff/RosterToolbar'
import ShiftPanel from '@/components/staff/ShiftPanel'
import { mealMinutesNeeded } from '@/lib/staff/award-rules'
import { newLine, toShift, usualBreak, usualLength, usualShifts } from '@/lib/staff/shift-line'
import WageSummary from '@/components/staff/WageSummary'
import RosterPriceCard from '@/components/staff/RosterPriceCard'
import RosterRuleCheck, { type RuleBreach } from '@/components/staff/RosterRuleCheck'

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
  useEffect(() => { const q = new URLSearchParams(window.location.search), w = q.get('week'); if (q.get('site')) setSite(q.get('site')); if (w && /^\d{4}-\d{2}-\d{2}$/.test(w)) setWeekStart(venueMonday('UTC', new Date(w + 'T12:00:00Z'))); setLinked(true) }, [])
  const [shifts, setShifts] = useState<ShiftEntry[]>([]), shiftsNow = useRef(shifts); shiftsNow.current = shifts
  const [summary, setSummary] = useState<RosterSummary>(EMPTY_SUMMARY)
  const [staff, setStaff] = useState<StaffMember[]>([])
  const [areas, setAreas] = useState<AreaOption[]>([])
  const [loading, setLoading] = useState(true)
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
  const [showAvailability, setShowAvailability] = useState(false)
  const [showTemplates, setShowTemplates] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [conflicts, setConflicts] = useState<string[]>([])
  const [more, setMore] = useState(false), [history, setHistory] = useState(false)
  const [loadNote, setLoadNote] = useState<string | null>(null), [loadFailed, setLoadFailed] = useState(false)
  const [line, setLine] = useState<DayLineData | null>(null), [lineFailed, setLineFailed] = useState(false)
  // M23 — read through the one cache: after a save on any screen this page reads again, and hours changed in Settings are
  // here when the owner comes back. Edits not yet saved are never read over (`dirty`, looked at when the answer lands).
  const read = useReader()
  const dirty = useRef(false); dirty.current = isDirty
  // TEAM-6 — every edit is a step that can be taken back, until the week is read again. `savedAs` is the week as last saved: undone back to it, there is nothing to save.
  const [steps, setSteps] = useState<{ back: ShiftEntry[][]; on: ShiftEntry[][] }>({ back: [], on: [] }), savedAs = useRef<ShiftEntry[] | null>(null), forget = () => setSteps({ back: [], on: [] })
  const edit = useCallback((next: ShiftEntry[]) => { const was = shiftsNow.current; setSteps(v => ({ back: [...v.back, was].slice(-60), on: [] })); shiftsNow.current = next; setShifts(next); setIsDirty(true) }, [])
  const patchShift = useCallback((id: string, patch: Partial<ShiftEntry>) => { const next = shiftsNow.current.map(x => (x.id === id ? { ...x, ...patch } : x)); if (savedAs.current === shiftsNow.current) savedAs.current = next; shiftsNow.current = next; setShifts(next) }, [])
  const jump = useCallback((from: 'back' | 'on') => {
    const to = steps[from][steps[from].length - 1]; if (!to) return
    const here = shiftsNow.current, other = from === 'back' ? 'on' : 'back'
    setSteps({ ...steps, [from]: steps[from].slice(0, -1), [other]: [...steps[other], here] } as typeof steps); shiftsNow.current = to; setShifts(to); setIsDirty(to !== savedAs.current); setToast(null)
  }, [steps])
  const undo = steps.back.length ? () => jump('back') : null, redo = steps.on.length ? () => jump('on') : null
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null, typing = !!t?.closest('textarea, [contenteditable=true], input:not([type=time]):not([type=checkbox]):not([type=date])'), key = e.key.toLowerCase()
      if (!(e.ctrlKey || e.metaKey) || e.altKey || typing) return
      if (key === 'z' && !e.shiftKey && steps.back.length) { e.preventDefault(); jump('back') } else if (((key === 'z' && e.shiftKey) || key === 'y') && steps.on.length) { e.preventDefault(); jump('on') }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [steps, jump])
  const loadLine = useCallback(async () => {
    try { setLine(await read<DayLineData>(`/api/staff/roster/dayline?week_start=${weekStart}${site ? `&outlet_id=${site}` : ''}`, { what: 'the day line', quiet: true })); setLineFailed(false) } catch { setLineFailed(true) }
  }, [weekStart, site, read])
  useEffect(() => { setLine(null); setLineFailed(false); if (linked) void loadLine() }, [loadLine, linked])
  const isOwner = line?.owner === true
  // The full member list is the owner's. A manager who may edit the roster gets names and jobs from Day line, so the shift form and grid are not empty.
  useEffect(() => { if (line && !line.owner) setStaff(prev => (prev.length ? prev : line.people.map(p => ({ id: p.id, first_name: p.name.split(' ')[0], last_name: p.name.split(' ').slice(1).join(' '), position: p.job, color: p.color ?? '#6366f1', employment_type: '' })))) }, [line, staff.length])
  const [breaches, setBreaches] = useState<RuleBreach[]>([])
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

  const weekDays = weekDatesFrom(weekStart)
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
    try {
      type Members = { members?: StaffMember[] }; type Areas = { areas?: AreaOption[] }
      let rosterRead = true
      const [rosterData, staffData, areasData] = await Promise.all([
        read<RosterAnswer>(`/api/staff/roster?week_start=${weekStart}${site ? `&outlet_id=${site}` : ''}`, { what: 'this week’s roster', quiet: true }).catch((): RosterAnswer => { rosterRead = false; return {} }),
        // The owner's list; a manager is refused it and gets names from Day line below, so that is not an error to show.
        read<Members>('/api/staff/members?status=active&limit=100', { what: 'your team', quiet: true }).catch((): Members => ({})),
        read<Areas>('/api/staff/areas', { what: 'your areas', quiet: true }).catch((): Areas => ({})),
      ])
      if (again && (dirty.current || !rosterRead)) return   // someone started editing, or the line dropped: keep what is here
      setSites(rosterData.sites ?? [])
      if (!site && (rosterData.sites ?? []).length > 1 && rosterData.outlet_id) { setSite(rosterData.outlet_id); return }   // loads again, for that site by name
      // ROSTER-ONE — an unread roster is not an empty one: say so before anyone builds over it.
      setLoadNote(rosterRead ? rosterData.skipped_note ?? null : 'This week\'s roster could not be loaded. Reload the page before you change anything.')
      const next = usableShifts(rosterData.shifts, venueTz).shifts
      { const same = again && JSON.stringify(shiftsNow.current) === JSON.stringify(next); if (!same) { setShifts(next); forget() } savedAs.current = same ? shiftsNow.current : next }   // the same week is not priced and checked again
      setSeen({ published: rosterData.published === true, waiting: !!rosterData.waiting, saved: !!rosterData.roster })
      setLoadFailed(!rosterRead)
      setSummary(rosterData.summary ?? EMPTY_SUMMARY)
      if (staffData.members || !again) setStaff((staffData.members ?? []).map((m: StaffMember) => ({ ...m, color: m.color ?? '#6366f1' })))
      if (areasData.areas || !again) setAreas(areasData.areas ?? [])
    } catch {
      // TEAM-5 — a failed read used to be swallowed here, and the page showed an empty week.
      setShifts([]); setSummary(EMPTY_SUMMARY); setSeen({ published: false, waiting: false, saved: false }); setLoadFailed(true)
      setLoadNote('This week\'s roster could not be loaded. Reload the page before you change anything.')
    }
    setLoading(false)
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
  const handleSave = async (): Promise<boolean> => {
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
      if (data.shifts) { savedAs.current = data.shifts; setShifts(data.shifts); setSummary(data.summary ?? EMPTY_SUMMARY) }
      recordPriceEdit('save', shifts)
      setIsDirty(false)
      setSeen(v => ({ ...v, saved: true, waiting: data.waiting === true }))
      showToast((data.notice ? data.notice + ' ' : '') + (data.waiting ? 'Saved. Staff still see the week as you published it. Publish to show them the changes.' : 'Roster saved as draft'))
      done = true
    } catch { showToast('Save failed — try again') }
    setIsSaving(false)
    return done
  }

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
    setShowTemplates(false); showToast(`Loaded template: ${template.name}` + (skipped ? ` (${skipped} entries had no usable times)` : ''))
  }

  const handlePublish = async () => {
    // TEAM-3 — each breach is said before publishing; the owner decides.
    const warn = breaches.length ? `${breaches.length} ${breaches.length === 1 ? 'thing' : 'things'} to look at first:\n${breaches.slice(0, 6).map(b => '• ' + b.text).join('\n')}${breaches.length > 6 ? `\n• and ${breaches.length - 6} more, listed under the cost card` : ''}\n\n` : ''
    if (!confirm(`${warn}Publish this roster${warn ? ' anyway' : ''}? Anyone whose shift is new or changed is told by email and SMS.`)) return
    setIsPublishing(true)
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
    if (shifts.length > 0 && !confirm(`Replace the ${shifts.length} shifts on this week with a new draft?${shifts.some(s => s.locked || s.absent || s.pattern) ? ' Locked shifts, repeating weeks and anyone marked absent stay as they are.' : ''}${seen.published ? ' Staff keep seeing the week as you published it until you publish again.' : ''}`)) return
    // A lock or a repeating shift set just now has to be saved for the draft to work around it.
    if (isDirty && shifts.some(s => s.locked || s.pattern) && !(await handleSave())) return
    setIsGenerating(true)
    setAiReasoning(null)
    try {
      const res = await saveFetch('/api/staff/roster/ai-draft', {
        inline: true, alone: true, // the save below is the one that changes the week
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week_start: weekStart, outlet_id: site, ...o }),
      })
      const data = await res.json() as { shifts?: ShiftEntry[]; reasoning?: string; conflicts?: string[]; error?: string } & Partial<DraftExtras>
      if (res.ok) setExtras({ holidays: data.holidays ?? [], forecast: data.forecast ?? [] })
      if (!res.ok) { showToast(data.error ?? 'AI draft failed'); setIsGenerating(false); return }
      if (data.shifts && data.shifts.length > 0) {
        forget(); setShifts(data.shifts)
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
          if (saveRes.ok && saved.shifts) { setSeen(v => ({ ...v, saved: true, waiting: saved.waiting === true })); savedAs.current = saved.shifts; setShifts(saved.shifts); setSummary(saved.summary ?? EMPTY_SUMMARY) }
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

  return (
    <div className="flex flex-col h-full" style={{ background: '#0d0d14', color: '#e5e7eb' }}>
      {/* Header */}
      <div className="px-4 md:px-6 py-3 md:py-4 border-b flex-shrink-0" style={{ borderColor: 'rgba(255,255,255,0.06)', background: '#13131a' }}>
        <div className="flex items-baseline justify-between mb-2 md:mb-4">
          <div>
            <h1 className="font-semibold text-white text-lg">Roster Builder</h1>
            {!loading && !loadNote && <p role="status" data-seen={seen.published ? 'published' : 'draft'} style={{ fontSize: 14.5, lineHeight: 1.5, margin: '4px 0 0', color: 'var(--text-secondary, #A8B5A8)' }}><b style={{ color: seen.published ? '#9AD0B2' : '#F2C078' }}>{seen.published ? 'Published' : 'Draft'}</b>{seen.published ? seen.waiting ? '. You have saved changes your staff can’t see yet. Publish to show them.' : '. Your staff can see this week.' : seen.saved ? '. Your staff can’t see this week yet.' : '. Nothing is saved for this week yet.'}{isDirty ? ' You have changes that are not saved.' : ''}</p>}
          </div>
        </div>
        {sites.length > 1 && <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #A8B5A8)', marginBottom: 12, maxWidth: 320 }}>Site<select value={site ?? ''} onChange={e => { if (isDirty && !confirm('This week has changes you have not saved. Leave them?')) return; setSite(e.target.value) }} style={{ display: 'block', width: '100%', minHeight: 46, marginTop: 5, borderRadius: 10, border: '1px solid rgba(127,127,127,.35)', background: 'var(--bg-elevated)', color: 'var(--text-primary, #E8EDE7)', padding: '8px 12px', fontSize: 16, fontFamily: 'inherit' }}>{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        {/* TEAM-5 — on a phone this row pushed the shifts off the screen, so it opens from one button there. On a wide screen it is always out. */}
        <button type="button" className="md:hidden" aria-expanded={more} onClick={() => setMore(v => !v)} style={{ minHeight: 44, background: 'none', border: 'none', padding: 0, fontSize: 14.5, fontFamily: 'inherit', textDecoration: 'underline', color: 'var(--text-primary, #E8EDE7)', cursor: 'pointer' }}>{more ? 'Fewer choices' : 'Rules, breaks and more'}</button>
        <div className={more ? 'flex' : 'hidden md:flex'} style={{ flexWrap: 'wrap', gap: '0 18px', marginBottom: 6 }}>
          <button type="button" className="md:hidden" onClick={() => void handleCopyLastWeek()} style={{ minHeight: 44, background: 'none', border: 'none', padding: 0, fontSize: 14.5, fontFamily: 'inherit', textDecoration: 'underline', color: 'var(--text-primary, #E8EDE7)', cursor: 'pointer' }}>Copy last week</button>
          <a href="/dashboard/staff/rules" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 14.5, color: 'var(--text-primary, #E8EDE7)' }}>Roster rules</a>
          {shifts.length > 0 && <button type="button" onClick={() => void handlePlanBreaks()} style={{ minHeight: 44, background: 'none', border: 'none', padding: 0, fontSize: 14.5, fontFamily: 'inherit', textDecoration: 'underline', cursor: 'pointer', color: 'var(--text-primary, #E8EDE7)' }}>Plan break times</button>}
          {seen.waiting && <button type="button" onClick={() => void dropChanges()} style={{ minHeight: 44, background: 'none', border: 'none', padding: 0, fontSize: 14.5, fontFamily: 'inherit', textDecoration: 'underline', cursor: 'pointer', color: 'var(--text-primary, #E8EDE7)' }}>Drop my changes</button>}
          {seen.published && <button type="button" onClick={() => void takeBack()} style={{ minHeight: 44, background: 'none', border: 'none', padding: 0, fontSize: 14.5, fontFamily: 'inherit', textDecoration: 'underline', cursor: 'pointer', color: 'var(--text-primary, #E8EDE7)' }}>Take it back from staff</button>}
          {seen.saved && <button type="button" onClick={() => setHistory(true)} style={{ minHeight: 44, background: 'none', border: 'none', padding: 0, fontSize: 14.5, fontFamily: 'inherit', textDecoration: 'underline', cursor: 'pointer', color: 'var(--text-primary, #E8EDE7)' }}>Who changed it</button>}
          {shifts.length > 0 && <button type="button" onClick={handleClear} style={{ minHeight: 44, background: 'none', border: 'none', padding: 0, fontSize: 14.5, fontFamily: 'inherit', textDecoration: 'underline', cursor: 'pointer', color: 'var(--text-primary, #E8EDE7)' }}>Clear the week</button>}
        </div>
        <RosterToolbar
          weekStart={weekStart}
          onPrevWeek={() => openWeek(addWeeks(weekStart, -1))}
          onNextWeek={() => openWeek(addWeeks(weekStart, 1))}
          onCopyLastWeek={handleCopyLastWeek}
          onAIDraft={() => setDrafting(v => !v)}
          onSave={() => void handleSave()}
          onPublish={handlePublish}
          isDirty={isDirty}
          isGenerating={isGenerating}
          isSaving={isSaving}
          isPublishing={isPublishing}
          shiftCount={shifts.length}
        />
      </div>

      {drafting && <div className="px-3 md:px-6 py-3 flex-shrink-0"><RosterDraftPanel weekStart={weekStart} hasShifts={shifts.length > 0} busy={isGenerating} extras={extras} onDraft={o => void handleAIDraft(o)}
        onUseOlder={old => { const next = usableShifts(old, venueTz).shifts; edit(next); detectConflicts(next); showToast('The older draft is on the roster, unsaved.') }} /></div>}

      {!loading && !loadFailed && shifts.length > 0 && <div className="px-3 md:px-6 pt-3 flex-shrink-0"><AriaBuilt week={weekStart} site={site} published={seen.published} /></div>}

      {/* TEAM-5 — the one schedule. If what it needs cannot be read, the plain grid still shows the week and can change it. */}
      {!loadFailed && !lineFailed && <div className="px-3 md:px-6 py-3 flex-shrink-0">
        {loading || !line || line.week !== weekStart ? <div aria-busy="true" aria-label="Loading the schedule" style={{ height: 260, borderRadius: 14, background: 'var(--bg-surface)' }} /> : <Schedule data={line} week={weekStart} days={weekDays} site={site} venue={(business as unknown as { name?: string } | null)?.name ?? ''} shifts={shifts} breaches={breaches} tools={{ dirty: isDirty, published: seen.published, save: handleSave, reload: said => { void loadLine(); void loadWeek(); showToast(said) } }} areas={areas} published={seen.published}
          onChange={(next, said) => { edit(next); detectConflicts(next); if (said) showToast(said) }} onPatch={patchShift} templates={usualFrom} past={{ undo, redo }} onReload={what => { void loadLine(); if (what === 'roster') void loadWeek() }} onSaid={showToast} onWeek={openWeek} />}
      </div>}

      {/* AI Reasoning banner */}
      {aiReasoning && (
        <div className="px-6 py-2.5 text-xs flex items-start gap-2 flex-shrink-0"
          style={{ background: 'rgba(127,184,151,0.1)', borderBottom: '1px solid rgba(127,184,151,0.25)', color: '#9AD0B2' }}>
          <span className="mt-0.5">✨</span>
          <span>{aiReasoning}</span>
          <button onClick={() => setAiReasoning(null)} className="ml-auto opacity-60 hover:opacity-100">✕</button>
        </div>
      )}

      {/* Wage summary */}
      <div className="px-6 py-3 flex-shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        {!loading && !loadFailed && <WageSummary summary={summary} weekDays={weekDays} days={shifts.length ? pricedDays : null} />}
      </div>

      {/* MB1 PRICED-ROSTER — advisory cost card before Publish (owner-only; never blocks publishing) */}
      {shifts.length > 0 && (
        <div className="px-6 py-3 flex-shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <RosterPriceCard weekStart={weekStart} shifts={shifts} onPriced={onPriced} />
        </div>
      )}

      {!loading && !loadNote && <div className="px-6 py-3 flex-shrink-0"><RosterTyped weekStart={weekStart} outletId={site} shifts={shifts} onUse={next => { edit(next); detectConflicts(next); showToast('On the roster now, unsaved.') }} /></div>}
      <div className="px-6 flex-shrink-0"><WeekOutlook weekStart={weekStart} /></div>

      {/* TEAM-3 — award and fatigue breaches in sentences, and the wage target, before Publish. Advisory: it never blocks. */}
      {shifts.length > 0 && (
        <div className="px-6 py-3 flex-shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <RosterRuleCheck weekStart={weekStart} shifts={shifts} outletId={site} onChecked={setBreaches} />
          <a href={`/print/roster/${weekStart}${site ? `?site=${site}` : ''}`} target="_blank" rel="noreferrer" style={{ display: 'inline-block', padding: '12px 0 0', fontSize: 14.5, color: 'var(--text-primary, #E8EDE7)' }}>Print {seen.published ? 'what staff can see' : 'the saved roster'} for the wall →</a>
        </div>
      )}

      {/* Extra toolbar buttons */}
      <div className="px-6 py-2 flex-shrink-0 flex gap-2 flex-wrap" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        <button onClick={() => setShowTemplates(v => !v)} className="text-xs px-3 py-1.5 rounded-lg" style={{ background: showTemplates ? 'rgba(127,184,151,0.15)' : 'rgba(255,255,255,0.05)', color: showTemplates ? '#7FB897' : 'rgba(255,255,255,0.5)', border: '1px solid rgba(255,255,255,0.1)' }}>Templates</button>
        <button onClick={() => setShowAvailability(v => !v)} className="text-xs px-3 py-1.5 rounded-lg" style={{ background: showAvailability ? 'rgba(127,184,151,0.15)' : 'rgba(255,255,255,0.05)', color: showAvailability ? '#7FB897' : 'rgba(255,255,255,0.5)', border: '1px solid rgba(255,255,255,0.1)' }}>Availability</button>
      </div>

      {loadNote && (
        <div className="px-6 py-2 flex-shrink-0" role="status" style={{ background: 'rgba(245,158,11,0.08)', borderBottom: '1px solid rgba(245,158,11,0.25)' }}>
          <p role="alert" style={{ color: '#F2C078', fontSize: 14.5, margin: '2px 0' }}>{loadNote}{loadFailed && <button type="button" onClick={() => void loadWeek()} style={{ minHeight: 44, marginLeft: 12, padding: '0 14px', borderRadius: 10, border: '1px solid rgba(242,192,120,.5)', background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>Try again</button>}</p>
        </div>
      )}

      {/* Conflict warnings */}
      {conflicts.length > 0 && (
        <div className="px-6 py-2 flex-shrink-0" style={{ background: 'rgba(239,68,68,0.08)', borderBottom: '1px solid rgba(239,68,68,0.2)' }}>
          {conflicts.map((c, i) => <p key={i} className="text-xs" style={{ color: '#ef4444', margin: '2px 0' }}>{c}</p>)}
        </div>
      )}

      {/* Templates panel */}
      {showTemplates && (
        <div className="px-6 py-3 flex-shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)', background: 'rgba(127,184,151,0.03)' }}>
          <p className="text-xs font-semibold mb-2" style={{ color: '#7FB897' }}>Roster templates</p>
          {templates.length > 0 && (
            <div className="flex gap-2 flex-wrap mb-2">
              {templates.map(t => (
                <span key={t.id} style={{ display: 'inline-flex', border: '1px solid rgba(127,184,151,0.3)', borderRadius: 10, overflow: 'hidden' }}>
                  <button type="button" onClick={() => loadTemplate(t)} style={{ minHeight: 44, padding: '0 14px', fontSize: 14, background: 'rgba(127,184,151,0.1)', color: 'var(--text-primary, #E8EDE7)', border: 'none', cursor: 'pointer' }}>{t.name} ({(t.shifts ?? []).length} shifts)</button>
                  <button type="button" aria-label={`Delete the template ${t.name}`} onClick={() => void deleteTemplate(t)} style={{ minWidth: 44, minHeight: 44, fontSize: 14, background: 'transparent', color: 'var(--text-secondary, #A8B5A8)', border: 'none', borderLeft: '1px solid rgba(127,184,151,0.3)', cursor: 'pointer' }}>✕</button>
                </span>
              ))}
            </div>
          )}
          {templates.length === 0 && <p className="text-xs mb-2" style={{ color: 'rgba(255,255,255,0.55)' }}>No templates yet. Build a roster then save it.</p>}
          <div className="flex gap-2">
            <input value={templateName} onChange={e => setTemplateName(e.target.value)} placeholder="Template name…" className="text-xs px-2 py-1.5 rounded-lg flex-1" style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', outline: 'none' }} />
            <button onClick={saveTemplate} disabled={!templateName.trim() || shifts.length === 0} className="text-xs px-3 py-1.5 rounded-lg" style={{ background: '#2D5240', color: '#9AD0B2', border: 'none', cursor: 'pointer' }}>Save roster as template</button>
          </div>
        </div>
      )}

      {/* Availability panel */}
      {showAvailability && (
        <div className="px-6 py-3 flex-shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)', background: 'rgba(127,184,151,0.03)', overflowX: 'auto' }}>
          <p className="text-xs font-semibold mb-2" style={{ color: '#7FB897' }}>Staff availability</p>
          {availability.length === 0 ? (
            <p className="text-xs" style={{ color: 'rgba(255,255,255,0.55)' }}>No availability set. Staff can update their availability in the Staff Portal.</p>
          ) : (
            <table style={{ fontSize: 11, borderCollapse: 'collapse', minWidth: 400 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '3px 8px', color: 'rgba(255,255,255,0.55)' }}>Staff</th>
                  {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => <th key={d} style={{ padding: '3px 8px', color: 'rgba(255,255,255,0.55)' }}>{d}</th>)}
                </tr>
              </thead>
              <tbody>
                {[...new Set(availability.map(a => a.staff_member_id))].map(staffId => {
                  const staffAvail = availability.filter(a => a.staff_member_id === staffId)
                  const name = staffAvail[0]?.staff_name ?? 'Staff'
                  return (
                    <tr key={staffId}>
                      <td style={{ padding: '3px 8px', color: '#e5e7eb', fontWeight: 500 }}>{name}</td>
                      {[1,2,3,4,5,6,0].map(day => {
                        const a = staffAvail.find(av => av.available !== true && !av.specific_date && av.day_of_week === day)
                        const window = a ? unavailableWindow(a) : null
                        return (
                          <td key={day} style={{ padding: '3px 8px', textAlign: 'center' }}>
                            {!a ? <span style={{ color: '#7FB897' }}>✓</span> : <span style={{ color: '#ef4444' }}>✕{window ? ' ' + window : ''}</span>}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* The plain grid, only when the schedule above could not be read */}
      {lineFailed && !loading && !loadFailed && <div className="flex-1 overflow-auto px-6 py-4">
        <p role="alert" style={{ fontSize: 14.5, margin: '0 0 10px' }}>Leave, open shifts and what each hour needs could not be read, so this is the plain week. You can still change it. <button type="button" onClick={() => void loadLine()} style={{ minHeight: 44, textDecoration: 'underline', background: 'none', border: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>Try again</button></p>
          <RosterGrid
            loading={loading}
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

