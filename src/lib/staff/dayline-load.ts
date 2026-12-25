/**
 * TEAM-2 — the reads behind Day line. Who is on the team, when they can't work, when they are away (said as "On leave" or "Away sick", never
 * why), the hours they want, open shifts, and what each hour needs. No phone number leaves here with the roster; the owner's call button asks for
 * one person's at a time. Server only; the caller has checked who is asking.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { agreedHours, candidatesFor, costFor, type Candidate, type Gap } from './cover'
import { awayWord, shiftFor, at, paidHours, type DayNeed, type LineCheck } from './dayline'
import { readWants, sameWants, settled, type Wants } from './hours-wanted'
import { toDraftShifts } from './roster-price-load'
import { peopleNeeded, RosterDraftError } from './scheduler-load'
import { usableShifts } from './roster-shape'
import { mondayOf } from './schedule-week'
import type { VerifiedAwardKind } from './award-pay'
import { loadAwardContext } from './roster'
import { loadPicture, loadRequests } from './shift-requests-store'
import { shiftsElsewhere } from './sites'
import { loadAuto } from './auto-roster-store'
import { readPattern } from './roster-pattern'
import type { LeaveSpan } from './rostered'
import type { ShiftPart } from './shift-parts'
import type { Window } from './time-off'

export interface LinePerson { id: string; name: string; first: string; job: string; color: string | null; /** TEAM-5 — agreed hours a week: on their file, or typed for the auto-built week; 38 for full-time unless the owner said otherwise. null = not recorded. */ agreed: number | null; type: string | null; /** Has a shift here but is not on the active team list. */ gone?: boolean; /** Has a repeating pattern. */ repeats?: boolean; wants: Wants | null; /** What the other of the two said, when it is different. */ they_said: Wants | null; elsewhere_hours: number }
export interface DayLineData {
  week: string; today: string; timezone: string; owner: boolean; pay: boolean
  people: LinePerson[]
  away: Array<{ staff_id: string; from: string; to: string; word: string; asked: boolean; /** TEAM-5 — the hours, when it is part of a day. */ part?: Window }>
  open: Array<{ id: string; start: string; end: string; role: string | null; asked: number; /** TEAM-7 — put up by Aria's build. */ built?: boolean; /** And waiting with the owner's other changes, so another build or an Undo may take it down. */ unseen?: boolean }>
  needs: DayNeed[]
  /** TEAM-7 — what each hour needs is still being worked out; it comes in an answer of its own. */ needs_waiting?: boolean
  check: LineCheck & { shortest_hours: number | null; /** The awards that may cover the shop, for the check the page does itself. */ awards?: VerifiedAwardKind[] }
}
const WHY = { rule: 'your cover rules', sales: 'your recent sales', minimum: 'the usual minimum of 2, because you have set no cover rules', work: 'the jobs you added' }

async function needsFor(bid: string, week: string, site: string | null, now: Date): Promise<{ needs: DayNeed[]; shortest: number | null }> {
  const dates = Array.from({ length: 7 }, (_, i) => addDaysYmd(week, i))
  try {
    const p = await peopleNeeded(bid, week, { outletId: site, now })
    return { shortest: p.shortest_hours, needs: dates.map(date => {
      const d = p.days.find(x => x.date === date), why = [...new Set((d?.needs ?? []).map(n => WHY[n.why]))]
      if (!d?.needs) return { date, hours: null, why: null, closed: d?.status === 'closed' ? 'Your opening hours say you are closed.' : d?.status === 'holiday' ? `${p.holidays.find(h => h.date === date)?.name ?? 'Public holiday'}. Aria does not know if you are opening.` : d?.status === 'unknown_hours' ? 'No opening hours are saved for this day, so what it needs is unknown.' : null }
      return { date, closed: null, hours: d.needs.map(({ hour, people, role }) => ({ hour, people, role })), ...(d.areas ? { areas: d.areas } : {}), why: why.join(' and ') }
    }) }
  } catch (e) {
    // A week that is over, or no team yet. The line still draws; what each hour needed is simply not known.
    if (!(e instanceof RosterDraftError)) console.error('[dayline] needs not worked out:', (e as Error).message)
    return { shortest: null, needs: dates.map(date => ({ date, hours: null, closed: null, why: null })) }
  }
}

/** TEAM-7 — only what each hour of the week needs. It reads weeks of sales, which is most of the wait, and the grid can be drawn and used without it. */
export async function loadLineNeeds(bid: string, weekStart: string, site: string | null, now = new Date()): Promise<{ week: string; needs: DayNeed[]; shortest_hours: number | null }> {
  const week = mondayOf(weekStart), n = await needsFor(bid, week, site, now)
  return { week, needs: n.needs, shortest_hours: n.shortest }
}

/** `needs: false` = everything but what each hour needs, which the page then asks for by itself (loadLineNeeds). */
export async function loadDayLine(bid: string, weekStart: string, site: string | null, who: { owner: boolean; pay: boolean }, now = new Date(), o: { needs?: boolean } = {}): Promise<DayLineData> {
  const week = mondayOf(weekStart), end = addDaysYmd(week, 6)
  const later = o.needs === false
  const [pic, staffQ, requests, n, auto, ctx, other] = await Promise.all([
    loadPicture(bid, week, end, now),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,position,employment_type,color,custom_fields').eq('business_id', bid).eq('status', 'active').order('first_name').limit(200),
    loadRequests(bid, week),
    later ? { shortest: null, needs: Array.from({ length: 7 }, (_, i): DayNeed => ({ date: addDaysYmd(week, i), hours: null, closed: null, why: null })) } : needsFor(bid, week, site, now),
    loadAuto(bid), loadAwardContext(bid), resolveBusinessTimezone(bid).then(tz => shiftsElsewhere(bid, week, tz, site)),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  // This site's own week is on screen, edits and all; everything else around it comes from what is saved.
  const here = (s: { source: string; week_start: string; outlet_id: string | null }) => s.source === 'roster' && s.week_start === week && (!site || !s.outlet_id || s.outlet_id === site)
  const near = [...pic.days.shifts.filter(s => !here(s)), ...other.filter(s => !pic.days.shifts.some(x => x.id === s.id))].map(s => ({ id: s.id, staff_member_id: s.staff_member_id, start_time: s.start_time, end_time: s.end_time, break_minutes: s.break_minutes }))
  const team = (staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string | null; preferred_name: string | null; position: string | null; employment_type: string | null; color: string | null; custom_fields: unknown }>
  return {
    week, today: pic.today, timezone: pic.timezone, ...who,
    people: team.map(p => { const w = readWants(p.custom_fields); return {
      id: p.id, name: `${p.first_name} ${p.last_name ?? ''}`.trim(), first: p.preferred_name || p.first_name, job: p.position?.trim() || 'No job set', color: p.color, agreed: auto.contract[p.id] ?? agreedHours(p), type: p.employment_type, repeats: readPattern(p.custom_fields) !== null, wants: settled(w), they_said: w.owner && w.person && !sameWants(w.owner, w.person) ? w.person : null,
      elsewhere_hours: +near.filter(s => s.staff_member_id === p.id && s.start_time.slice(0, 10) >= week && s.start_time.slice(0, 10) <= end).reduce((t, s) => t + paidHours(s), 0).toFixed(2),
    } }),
    away: pic.leave.map(l => awayRow(l, who.owner)),
    open: pic.days.open.filter(o => o.date >= week && o.date <= end && (!site || !o.outlet_id || o.outlet_id === site)).map(o => ({ id: o.id, start: o.start_time, end: o.end_time, role: o.role, asked: requests.filter(r => r.status === 'pending' && r.detail.kind === 'claim' && r.detail.shift.shift_id === o.id).length, ...(o.built ? { built: true } : {}), ...(o.unseen ? { unseen: true } : {}) })),
    needs: n.needs, ...(later ? { needs_waiting: true } : {}),
    check: {
      near, unavailable: pic.unavailable.map(u => ({ staff_member_id: u.staff_member_id, day_of_week: u.day_of_week, specific_date: u.specific_date, unavailable_from: u.unavailable_from, unavailable_until: u.unavailable_until })),
      leave: pic.leave.map(l => ({ staff_id: l.staff_id, start_date: l.start_date, end_date: l.end_date, status: l.status, ...(l.part ? { part: l.part } : {}) })), rest_hours: pic.rest_hours, max_week_hours: pic.max_week_hours,
      lapsed: pic.lapsed ? [...pic.lapsed] : undefined, untrained: pic.untrained ? [...pic.untrained.keys()] : undefined, shortest_hours: n.shortest, awards: ctx.awards,
    },
  }
}

const awayRow = (l: LeaveSpan, owner: boolean) => ({ staff_id: l.staff_id, from: l.start_date, to: l.end_date, word: awayWord(l.leave_type, owner) as string, asked: l.status !== 'approved', ...(l.part ? { part: l.part } : {}) })

export interface SpanShift { id: string; staff_member_id: string; staff_name: string; start_time: string; end_time: string; break_minutes: number; area_id: string | null; area_name: string | null; parts?: ShiftPart[] | null; published: boolean; absent: boolean; elsewhere: boolean }
export interface SpanData { from: string; to: string; today: string; timezone: string; shifts: SpanShift[]; /** Monday to what staff can see of it. */ weeks: Record<string, 'published' | 'draft' | 'empty'>; away: DayLineData['away']; open: Array<{ id: string; start: string; end: string }>; unavailable: DayLineData['check']['unavailable'] }
/** TEAM-5 — several weeks as they are saved, for the 4-week view. No pay, no phone, no kind of leave. */
export async function loadSpan(bid: string, from: string, to: string, site: string | null, owner: boolean): Promise<SpanData> {
  const pic = await loadPicture(bid, from, to), inside = (d: string) => d >= from && d <= to, weeks: SpanData['weeks'] = {}
  for (let w = mondayOf(from); w <= to; w = addDaysYmd(w, 7)) weeks[w] = 'empty'
  const elsewhere = (o: string | null | undefined) => !!site && !!o && o !== site
  const shifts = pic.days.shifts.filter(s => inside(s.start_time.slice(0, 10)))
  for (const s of shifts) if (s.source === 'roster' && !elsewhere(s.outlet_id) && s.week_start in weeks) weeks[s.week_start] = s.published ? 'published' : 'draft'
  return {
    from, to, today: pic.today, timezone: pic.timezone, weeks, away: pic.leave.map(l => awayRow(l, owner)),
    shifts: shifts.map(s => ({ id: s.id, staff_member_id: s.staff_member_id, staff_name: s.staff_name, start_time: s.start_time, end_time: s.end_time, break_minutes: s.break_minutes, area_id: s.area_id, area_name: s.area_name, parts: s.parts ?? null, published: s.published, absent: !!s.absent, elsewhere: elsewhere(s.outlet_id) })),
    open: pic.days.open.filter(o => inside(o.date) && !elsewhere(o.outlet_id)).map(o => ({ id: o.id, start: o.start_time, end: o.end_time })),
    unavailable: pic.unavailable.map(u => ({ staff_member_id: u.staff_member_id, day_of_week: u.day_of_week, specific_date: u.specific_date, unavailable_from: u.unavailable_from, unavailable_until: u.unavailable_until })),
  }
}

/** TEAM-5 — everyone's number, for the owner's phone column and call list only. */
export async function phonesOf(bid: string): Promise<Record<string, string>> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,mobile').eq('business_id', bid).eq('status', 'active').order('id').limit(300)
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return Object.fromEntries(((data ?? []) as Array<{ id: string; mobile: string | null }>).flatMap(p => { const n = p.mobile?.replace(/[^\d+]/g, ''); return n ? [[p.id, n]] : [] }))
}

export type LineCandidate = Omit<Candidate, 'mobile'>
/** Who could take this stretch of a day, against the roster as it is on screen. The list, the checks and the cost are cover.ts's own. */
export async function whoFor(bid: string, i: { date: string; from: number; to: number; role: string | null; site: string | null; shifts: unknown[]; exact: boolean }, pay: boolean): Promise<{ start: string; end: string; break_minutes: number; lengthened: boolean; people: LineCandidate[] }> {
  const week = mondayOf(i.date), pic = await loadPicture(bid, week, addDaysYmd(week, 6)), drawn = usableShifts(i.shifts, pic.timezone).shifts
  let span = { from: i.from, to: i.to }, brk = 0
  try {
    const need = await peopleNeeded(bid, week, { outletId: i.site }), open = need.days.find(d => d.date === i.date)?.needs
    if (!i.exact) span = shiftFor(i.from, i.to, need.shortest_hours, (open?.[0]?.hour ?? 0) * 60, ((open?.[open.length - 1]?.hour ?? 23) + 1) * 60)
    brk = need.meal(span.to - span.from)
  } catch (e) { if (!(e instanceof RosterDraftError)) throw e }
  const start = at(i.date, span.from), end = at(i.date, span.to)
  const gap: Gap = { id: 'new', kind: 'open', week_start: week, start, end, break_minutes: brk, role: i.role, outlet_id: i.site, from: null }
  const others = pic.days.shifts.filter(s => !(s.source === 'roster' && s.week_start === week && (!i.site || !s.outlet_id || s.outlet_id === i.site))), now = [...others, ...drawn.map(s => ({ ...s, week_start: week, published: false, source: 'roster' as const }))]
  const { people } = await candidatesFor(bid, gap, { ...pic, shifts: now, days: { ...pic.days, shifts: now } })
  return { start, end, break_minutes: brk, lengthened: span.to - span.from > i.to - i.from, people: people.map(({ mobile: _m, ...p }) => (pay ? p : { ...p, cost_cents: null })) }
}

/** What a shift costs before and after a change. null = a pay rate is missing. */
export async function costChange(bid: string, was: unknown, now: unknown): Promise<{ was: number | null; now: number | null }> {
  const [a, b] = [toDraftShifts([was])[0], toDraftShifts([now])[0]]
  const price = async (s: typeof a) => (s ? (await costFor(bid, { id: s.id, start: s.start_time, end: s.end_time, break_minutes: s.break_minutes, role: s.role ?? null }, [s.staff_member_id])).get(s.staff_member_id) ?? null : null)
  const [x, y] = await Promise.all([price(a), price(b)])
  return { was: x, now: y }
}

export async function phoneOf(bid: string, staffId: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('mobile').eq('id', staffId).eq('business_id', bid).maybeSingle()
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return (data as { mobile: string | null } | null)?.mobile?.replace(/[^\d+]/g, '') || null
}
