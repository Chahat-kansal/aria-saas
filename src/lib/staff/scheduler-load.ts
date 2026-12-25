/**
 * ROSTER-ONE — the reads behind scheduleWeek() and the award pricing after it. Server only; writes nothing.
 * Callers pass a business id they have already checked the user (or cron) may act for.
 */
import { seenBefore } from './build-openings'
import { readStaffingRules } from './cover-rules'
import { usualArea as usualAreaOf } from './schedule-grid'
import { usualNights } from './usual-nights'
import { keepsOff } from './work-papers'
import { currentDocs, loadStaffDocs } from './staff-docs'
import { allRows } from '@/lib/pos/read-all'
import { AWARD_RULES, effectiveRules, mealMinutesNeeded } from './award-rules'
import { mealLimitHours, planBreaks } from './break-plan'
import { shiftsElsewhere } from './sites'
import { loadTeamRules, type SchedulePriority } from './team-rules'
import { readHr } from './person-hr'
import { inUse, loadAuto, loadNoticed } from './auto-roster-store'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd, toAESTStart, toAESTWallClock } from '@/lib/date-au'
import { normaliseTime, type HoursRow } from '@/lib/trading-hours'
import { auPublicHolidaysFor, isAuPublicHoliday, normaliseAuState } from '@/lib/au-public-holidays'
import { hydrateShiftCosts, loadAwardContext, summariseRoster, type ShiftEntry } from './roster'
import type { LeaveRow, Unavailability } from './roster-cover'
import { readWants, settled } from './hours-wanted'
import { untouched } from './roster-pattern'
import { partOf } from './time-off'
import { mondayOf, venueToday } from './schedule-week'
import { naiveWall, unavailableOn, unavailableWindow, usableShifts } from './roster-shape'
import { readWeek } from './roster-store'
import type { RevenueDay } from '@/lib/aria/revenue-snapshot'
import { typedForecast } from './sales-plan-store'
import {
  DEFAULT_MIN_COVER, salesPerWorkHour, scheduleWeek, weekdayOf, type BookedShift, type DayStatus, type ForecastHint, type SalesPattern, type ScheduleInput, type SchedulePerson,
  type ScheduleResult, type StaffingRule,
} from './scheduler'

const SALES_DAYS = 28
const PAGE = 1000
const PAGES_AT_ONCE = 5
const MAX_PAGES = 60

export interface SaleRow { created_at: string; total_amount: number | string | null }

/** Sales → average dollars per trading day, by the venue's weekday and hour. Public holidays are left out. */
export function salesPattern(sales: SaleRow[], timezone: string, isHoliday: (date: string) => boolean = () => false): SalesPattern {
  const total: Record<number, Record<number, number>> = {}
  const dates: Record<number, Set<string>> = {}
  for (const s of sales) {
    const wall = toAESTWallClock(s.created_at, timezone)
    const date = wall.toISOString().slice(0, 10)
    if (isHoliday(date)) continue
    const dow = wall.getUTCDay(), hour = wall.getUTCHours()
    total[dow] ??= {}
    total[dow][hour] = (total[dow][hour] ?? 0) + (Number(s.total_amount) || 0)
    ;(dates[dow] ??= new Set()).add(date)
  }
  const out: SalesPattern = { byDowHour: {}, tradedDays: {} }
  for (const [dow, set] of Object.entries(dates)) {
    out.tradedDays[Number(dow)] = set.size
    out.byDowHour[Number(dow)] = Object.fromEntries(Object.entries(total[Number(dow)]).map(([h, v]) => [h, v / set.size]))
  }
  return out
}

/** The same pattern from takings already split by day and hour (getRevenueByDay). */
export function patternOfDays(sold: RevenueDay[], isHoliday: (date: string) => boolean = () => false): SalesPattern {
  const out: SalesPattern = { byDowHour: {}, tradedDays: {} }
  for (const d of sold) {
    if (isHoliday(d.date)) continue
    const dow = weekdayOf(d.date), hours = (out.byDowHour[dow] ??= {})
    out.tradedDays[dow] = (out.tradedDays[dow] ?? 0) + 1
    for (const [h, v] of Object.entries(d.by_hour)) hours[Number(h)] = (hours[Number(h)] ?? 0) + v
  }
  for (const [dow, hours] of Object.entries(out.byDowHour)) for (const h of Object.keys(hours)) hours[Number(h)] /= out.tradedDays[Number(dow)]
  return out
}

/** Every completed sale in the window: PostgREST stops at 1,000 rows, so a busy venue needs pages. */
export async function loadSales(businessId: string, from: string, outletId: string | null): Promise<SaleRow[]> {
  const page = async (n: number): Promise<SaleRow[]> => {
    let q = supabaseAdmin.from('pos_sales').select('created_at,total_amount')
      .eq('business_id', businessId).eq('status', 'completed').gte('created_at', from)
    if (outletId) q = q.or(`outlet_id.eq.${outletId},outlet_id.is.null`)
    const { data, error } = await q.order('created_at').order('id').range(n * PAGE, n * PAGE + PAGE - 1)
    if (error) throw new Error('pos_sales read failed: ' + error.message)
    return (data ?? []) as SaleRow[]
  }
  const first = await page(0)
  if (first.length < PAGE) return first
  const out = [...first]
  for (let n = 1; n < MAX_PAGES; n += PAGES_AT_ONCE) {
    const got = await Promise.all(Array.from({ length: PAGES_AT_ONCE }, (_, i) => page(n + i)))
    out.push(...got.flat())
    if (got.some(p => p.length < PAGE)) return out
  }
  return out
}

/** What the owner's chosen priority needs to know about each person. Nothing is read for the ordinary fair spread. */
async function priorityFor(businessId: string, kind: SchedulePriority, ids: string[], weekStart: string, today: string, tz: string, holiday: (d: string) => boolean): Promise<ScheduleInput['priority']> {
  if (kind === 'lowest_cost') {
    const day = [1, 2, 3, 0].map(n => addDaysYmd(weekStart, n)).find(d => !holiday(d)) ?? addDaysYmd(weekStart, 1)
    const priced = await hydrateShiftCosts(ids.map(id => ({ id, staff_member_id: id, staff_name: '', staff_color: '', outlet_id: null, area_id: null, area_name: null, role: null, start_time: `${day}T10:00:00`, end_time: `${day}T14:00:00`, break_minutes: 0, hours: 4, notes: null, ai_generated: true, confirmed_by_staff: false, status: 'scheduled' as const })), businessId, supabaseAdmin)
    return { kind, hourCents: Object.fromEntries(priced.filter(s => s.cost_cents > 0 && !s.pay_flags?.includes('rate_unknown')).map(s => [s.staff_member_id, Math.round(s.cost_cents / 4)])) }
  }
  if (kind === 'past_pattern') {
    const { data, error } = await allRows(supabaseAdmin.from('pos_timesheets').select('staff_member_id,clock_in').eq('business_id', businessId).gte('clock_in', toAESTStart(addDaysYmd(today, -56), tz)).order('clock_in', { ascending: false }).order('id'))
    if (error) throw new Error('pos_timesheets read failed: ' + error.message)
    const worked: Record<string, Record<number, number>> = {}
    for (const r of (data ?? []) as Array<{ staff_member_id: string | null; clock_in: string }>) if (r.staff_member_id) { const d = weekdayOf(naiveWall(r.clock_in, tz).slice(0, 10)); (worked[r.staff_member_id] ??= {})[d] = (worked[r.staff_member_id][d] ?? 0) + 1 }
    return { kind, worked }
  }
  return { kind }
}

export interface DraftOptions {
  minCover?: number
  openHolidays?: string[]
  forecast?: ForecastHint[]
  outletId?: string | null
  now?: Date
  /** TEAM-7 — takings by day the caller has already read (getRevenueByDay). They must cover the 28 days up to today; anything older is left out here. */
  sold?: RevenueDay[]
}

export type DraftWeek = Omit<ScheduleResult, 'shifts'> & {
  week_start: string
  outlet_id: string | null
  /** This week's roster to save: the new shifts plus any already on days that are over. Award-priced. */
  shifts: ShiftEntry[]
  total_cost_cents: number
  /** Shifts with no pay rate on file. Their cost is unknown, and is not in total_cost_cents. */
  unknown_cost_shifts: number
}

export class RosterDraftError extends Error {}

/** Everything the scheduler is given. The card shown before Generate and Generate itself both start here. */
async function loadScheduleInput(businessId: string, week: string, opts: DraftOptions) {
  const weekStart = mondayOf(week)
  const weekEnd = addDaysYmd(weekStart, 6)
  const ctx = await loadAwardContext(businessId)
  const tz = ctx.timezone as string
  const today = venueToday(tz, opts.now)
  if (weekEnd < today) throw new RosterDraftError('That week is already over. Pick this week or a later one.')
  const salesFrom = toAESTStart(addDaysYmd(today, -SALES_DAYS), tz)

  const [staffQ, hoursQ, availQ, leaveQ, rulesQ, extraQ, outletsQ, settingsQ, bizQ, thisWeek, before, after] = await Promise.all([
    supabaseAdmin.from('staff_members')
      .select('id,first_name,last_name,position,employment_type,color,pay_rate_cents,custom_fields,staff_member_skills(staff_skills(name))')
      .eq('business_id', businessId).eq('status', 'active').order('first_name').limit(200),
    supabaseAdmin.from('business_hours').select('day_of_week,open_time,close_time,is_closed').eq('business_id', businessId),
    supabaseAdmin.from('staff_availability')
      .select('*').eq('business_id', businessId),
    supabaseAdmin.from('staff_leave').select('staff_id,start_date,end_date,leave_type,status,notes')
      .eq('business_id', businessId).in('status', ['approved', 'pending']).lte('start_date', weekEnd).gte('end_date', weekStart),
    readStaffingRules(businessId).then(r => ({ data: r.rows, error: null as { message: string } | null })),
    allRows(supabaseAdmin.from('staff_shifts').select('staff_member_id,staff_name,start_time,end_time,break_minutes,status,area_id,outlet_id,ai_generated,created_at')
      .eq('business_id', businessId).gte('start_time', toAESTStart(addDaysYmd(weekStart, -1), tz)).lt('start_time', toAESTStart(addDaysYmd(weekStart, 8), tz)).order('id')),
    supabaseAdmin.from('pos_outlets').select('id').eq('business_id', businessId),
    supabaseAdmin.from('agent_settings').select('config').eq('business_id', businessId).eq('agent_type', 'labour_optimisation').maybeSingle(),
    supabaseAdmin.from('businesses').select('business_state').eq('id', businessId).maybeSingle(),
    readWeek(supabaseAdmin, businessId, weekStart, tz, opts.outletId),
    readWeek(supabaseAdmin, businessId, addDaysYmd(weekStart, -7), tz, opts.outletId),
    readWeek(supabaseAdmin, businessId, addDaysYmd(weekStart, 7), tz, opts.outletId),
  ])
  for (const [label, q] of [['staff_members', staffQ], ['business_hours', hoursQ], ['staff_availability', availQ], ['staff_leave', leaveQ],
    ['pos_staffing_rules', rulesQ], ['staff_shifts', extraQ], ['pos_outlets', outletsQ], ['agent_settings', settingsQ], ['businesses', bizQ]] as const) {
    if (q.error) throw new Error(label + ' read failed: ' + q.error.message)
  }

  const staff: SchedulePerson[] = ((staffQ.data ?? []) as unknown as Array<Record<string, unknown>>).map(m => ({
    id: String(m.id),
    name: [m.first_name, m.last_name].filter(Boolean).join(' ').trim() || 'Staff member',
    color: (m.color as string | null) ?? null, position: (m.position as string | null) ?? null, employment_type: (m.employment_type as string | null) ?? null,
    skills: ((m.staff_member_skills as Array<{ staff_skills: { name: string } | null }> | null) ?? []).map(k => k.staff_skills?.name).filter((n): n is string => Boolean(n)),
    wants: settled(readWants(m.custom_fields)),
  }))
  if (!staff.length) throw new RosterDraftError('No active staff found. Add your team in Dashboard > Staff first.')

  const outletId = thisWeek.outletId
  const severalOutlets = (outletsQ.data ?? []).length > 1
  const holiday = (d: string) => isAuPublicHoliday(d, ctx.state) === true
  const [sales, typed] = await Promise.all([opts.sold ? patternOfDays(opts.sold.filter(d => d.date >= addDaysYmd(today, -SALES_DAYS)), holiday) : loadSales(businessId, salesFrom, severalOutlets ? outletId : null).then(s => salesPattern(s, tz, holiday)), typedForecast(businessId, weekStart, outletId)])

  // Hand-added shifts and the weeks either side count: nobody is booked twice or loses their rest.
  const byName = new Map(staff.map(s => [s.name.toLowerCase(), s.id]))
  const extra: BookedShift[] = ((extraQ.data ?? []) as Array<Record<string, unknown>>).flatMap(s => {
    const id = s.staff_member_id ? String(s.staff_member_id) : byName.get(String(s.staff_name ?? '').trim().toLowerCase())
    if (!id || !s.end_time || String(s.status ?? '') === 'cancelled') return []
    return [{ staff_member_id: id, start_time: naiveWall(String(s.start_time), tz), end_time: naiveWall(String(s.end_time), tz), break_minutes: Number(s.break_minutes) || 0 }]
  })
  // A day is only rostered before it opens: once doors are open, today's roster is the one being worked.
  const nowWall = naiveWall((opts.now ?? new Date()).toISOString(), tz)
  const opensToday = normaliseTime(((hoursQ.data ?? []) as HoursRow[]).find(h => Number(h.day_of_week) === weekdayOf(today))?.open_time)
  const fromDate = opensToday && nowWall.slice(11, 16) >= opensToday ? addDaysYmd(today, 1) : today
  // TEAM-5 — a locked shift, a repeating pattern and a day someone is marked absent stay as they are; the draft works around them.
  const keep = thisWeek.shifts.filter(s => s.start_time.slice(0, 10) < fromDate || s.locked || s.absent || untouched(s, s.staff_member_id))
  const cfg = ((settingsQ.data as { config?: Record<string, unknown> } | null)?.config ?? {}) as { minimum_staff?: number; target_revenue_per_staff_hour?: number }

  const eff = effectiveRules(ctx.awards), [teamRules, auto, docs, areasQ] = await Promise.all([loadTeamRules(businessId), loadAuto(businessId), loadStaffDocs(businessId), supabaseAdmin.from('staff_areas').select('id,name,is_active').eq('business_id', businessId)])
  if (areasQ.error) throw new Error('staff_areas read failed: ' + areasQ.error.message)
  const areas = ((areasQ.data ?? []) as Array<{ id: string; name: string; is_active: boolean | null }>).filter(a => a.is_active !== false), live = new Set(areas.map(a => a.id))
  // TEAM-7 — four weeks back: where each person mostly works, and who works nights. Last week alone may be a week of leave.
  let recentQ = supabaseAdmin.from('pos_rosters').select('week_start,shifts').eq('business_id', businessId).gte('week_start', addDaysYmd(weekStart, -28)).lt('week_start', weekStart)
  if (outletId) recentQ = recentQ.eq('outlet_id', outletId)
  const { data: recentRows, error: recentErr } = await recentQ
  if (recentErr) throw new Error('pos_rosters read failed: ' + recentErr.message)
  const recent = ((recentRows ?? []) as Array<{ week_start: string; shifts: unknown }>).flatMap(w => usableShifts(w.shifts, tz).shifts.filter(s => !s.absent)), nights = usualNights(recent, (hoursQ.data ?? []) as HoursRow[])
  const usualArea = Object.fromEntries(staff.flatMap(s => { const id = usualAreaOf(s.id, recent); return id && live.has(id) ? [[s.id, id]] : [] }))
  // Open shifts the owner made fill their hours, and so do any staff can already see. The rest of Aria's last list is left out: this build makes it again.
  const wentOut = thisWeek.published ? (thisWeek.row?.published_at as string | null | undefined) ?? null : null
  const openNow = ((extraQ.data ?? []) as Array<Record<string, unknown>>).filter(s => s.status === 'open' && !s.staff_member_id && (s.ai_generated !== true || seenBefore(String(s.created_at), wentOut)) && s.end_time && (!s.outlet_id || !outletId || s.outlet_id === outletId)).map(s => ({ start_time: naiveWall(String(s.start_time), tz), end_time: naiveWall(String(s.end_time), tz), area_id: (s.area_id as string | null) ?? null }))
  // TEAM-5 — what the owner usually changes is only read when they said to use it.
  // Agreed hours on a person's file count too; a number typed for the auto-built week wins. Casual people have none.
  const onFile = Object.fromEntries(((staffQ.data ?? []) as unknown as Array<{ id: string; employment_type: string | null; custom_fields: unknown }>).flatMap(m => { const h = m.employment_type === 'casual' ? null : readHr(m.custom_fields).week_hours; return h && h > 0 && h <= 38 ? [[m.id, h]] : [] }))
  const habits = auto.learn ? inUse(auto, await loadNoticed(businessId, auto, tz)) : []
  const leaveRows = (leaveQ.data ?? []) as Array<{ staff_id: string | null; start_date: string; end_date: string; leave_type: string | null; status: string | null; notes: string | null }>
  const partDays = leaveRows.flatMap(l => { const w = l.status === 'approved' ? partOf(l) : null; return w ? [{ staff_member_id: String(l.staff_id), day_of_week: null, specific_date: l.start_date, unavailable_from: w.from, unavailable_until: w.to } as unknown as Unavailability] : [] })
  const rates = ((staffQ.data ?? []) as unknown as Array<{ pay_rate_cents: number | null }>).map(m => Number(m.pay_rate_cents) || 0).filter(r => r > 0)
  const priority = await priorityFor(businessId, teamRules.schedule_priority, staff.map(s => s.id), weekStart, today, tz, d => isAuPublicHoliday(d, ctx.state) === true)
  const input: ScheduleInput = {
    priority,
    weekStart, timezone: tz, state: ctx.state, awards: ctx.awards, staff,
    hours: (hoursQ.data ?? []) as HoursRow[],
    // TEAM-5 — a few hours off is a time they can't work, not a day away.
    unavailable: [...(availQ.data ?? []) as Unavailability[], ...partDays],
    leave: leaveRows.filter(l => !partOf(l)).map(l => ({
      staff_id: String(l.staff_id), start_date: String(l.start_date), end_date: String(l.end_date), leave_type: String(l.leave_type ?? 'leave'), status: String(l.status),
    })) as LeaveRow[],
    sales,
    // TEAM-7 — a figure the manager typed on the sales plan comes first (the scheduler takes the first one for a day).
    forecast: [...typed, ...(opts.forecast ?? [])],
    rules: ((rulesQ.data ?? []) as Array<StaffingRule & { outlet_id: string | null }>).filter(r => (!r.outlet_id || !outletId || r.outlet_id === outletId) && (!r.area_id || live.has(r.area_id))),
    areas, usualArea, openNow, nights,
    booked: [...extra, ...before.shifts, ...after.shifts, ...keep.filter(s => !s.absent)],
    // TEAM-3 — drafts at the other site count too: a new draft here must not take someone already pencilled in there.
    away: [...(severalOutlets ? await shiftsElsewhere(businessId, weekStart, tz, outletId) : []), ...keep.filter(s => s.absent)],
    minCover: opts.minCover ?? (Number(cfg.minimum_staff) > 0 ? Number(cfg.minimum_staff) : undefined),
    salesPerPersonHour: Number(cfg.target_revenue_per_staff_hour) > 0 ? Number(cfg.target_revenue_per_staff_hour) : undefined,
    openHolidays: opts.openHolidays, fromDate, outletId,
    lapsed: currentDocs(docs).flatMap(d => (d.expiry && keepsOff(d) && d.expiry.slice(0, 10) < weekEnd ? [{ staff_id: d.staff_id, name: d.name, expiry: d.expiry }] : [])),
    works: auto.works, noticed: habits, steady: { contract: { ...onFile, ...auto.contract }, ...(auto.same_days ? { last: before.shifts } : {}) },
    // TEAM-3 — the award's limits (award-rules.ts, the strictest of the awards that may cover the business) and the owner's wage target.
    limits: {
      restHours: eff.rest_hours, maxOrdinaryDayHours: eff.max_ordinary_day.ft_pt, minShiftHours: Math.max(eff.min_engagement.casual ?? 0, eff.min_engagement.part_time ?? 0) || null,
      mealMinutes: onSite => { let m = 0; for (let i = 0; i < 3; i++) m = mealMinutesNeeded(ctx.awards, (onSite - m) / 60); return m },
      labourTargetPct: teamRules.labour_target_pct, avgHourCents: rates.length ? Math.round(rates.reduce((a, r) => a + r, 0) / rates.length) : null,
    },
  }
  const stateMissing = !normaliseAuState((bizQ.data as { business_state?: string | null } | null)?.business_state)
  return { input, keep, tz, weekStart, outletId, severalOutlets, state: ctx.state, stateMissing }
}

export async function draftRosterWeek(businessId: string, week: string, opts: DraftOptions = {}): Promise<DraftWeek> {
  const { input, keep, tz, weekStart, outletId, severalOutlets, state, stateMissing } = await loadScheduleInput(businessId, week, opts)
  const plan = scheduleWeek(input)

  // TEAM-3 — each break gets a planned time, clear of the others. The owner can move or clear it.
  const priced = planBreaks(await hydrateShiftCosts(plan.shifts, businessId, supabaseAdmin, [...keep, ...plan.shifts, ...(input.away ?? []).filter(s => (s as { published?: boolean }).published === true).map((s, i) => ({ ...s, id: `away-${i}` }))]), input.rules ?? [], mealLimitHours(input.awards.map(k => AWARD_RULES[k].breaks.max_without_meal_hours)))
  const shifts = usableShifts([...keep, ...priced], tz).shifts
  const unknown = shifts.filter(s => !s.absent && !(s.cost_cents > 0)).length
  const warnings = [...plan.warnings]
  if (unknown) warnings.push(`${unknown} ${unknown === 1 ? 'shift has' : 'shifts have'} no pay rate on file, so the wage cost leaves ${unknown === 1 ? 'it' : 'them'} out.`)
  // The wage cost of trading on a public holiday, from the award engine's own prices.
  for (const h of plan.holidays.filter(x => x.rostered)) {
    const day = priced.filter(s => s.start_time.startsWith(h.date))
    if (!day.length) continue
    const wages = summariseRoster(day, { timezone: tz })
    warnings.push(day.some(s => !(s.cost_cents > 0))
      ? `The wage cost for ${h.name} is unknown, because someone on it has no pay rate on file.`
      : `Opening on ${h.name} costs $${(wages.total_cost_cents / 100).toFixed(2)} in wages for ${wages.total_hours} hours, at public holiday rates.`)
  }
  if (stateMissing && tz !== 'Australia/Melbourne') warnings.push(`Your state isn't set, so ${state} public holidays were used. Set it in Settings → Business Profile.`)
  if (severalOutlets) warnings.push('You have more than one outlet. This roster is for one of them. Nobody was given a shift that clashes with one they already have at another.')

  const totals = summariseRoster(shifts, { timezone: tz })
  return {
    ...plan, warnings, shifts, week_start: weekStart, outlet_id: outletId,
    total_hours: totals.total_hours, total_cost_cents: totals.total_cost_cents,
    unknown_cost_shifts: unknown,
  }
}

export interface RosterInputs {
  week_start: string
  days: Array<{ date: string; weekday: string; status: DayStatus; open: string | null; close: string | null; holiday: string | null }>
  staff: Array<{ name: string; /** what limits them this week, in words; empty = free all week */ limits: string[] }>
  leave: Array<{ name: string; from: string; to: string; status: string }>
  /** Weekdays with enough recent sales to use. Empty = opening hours only. */
  sales_weekdays: string[]
  min_cover: number
}

/** What Generate would use for this week, before it is pressed. The days come from the scheduler itself, so the two cannot disagree. */
export async function describeRosterInputs(businessId: string, week: string, opts: DraftOptions = {}): Promise<RosterInputs> {
  const { input, weekStart, state } = await loadScheduleInput(businessId, week, opts)
  const plan = scheduleWeek({ ...input, staff: [], booked: [], steady: undefined })
  const holidays = new Map(auPublicHolidaysFor(state).map(h => [h.date, h.name]))
  const nameOf = new Map(input.staff.map(s => [s.id, s.name]))
  return {
    week_start: weekStart,
    days: plan.days.map(d => {
      const row = input.hours.find(h => Number(h.day_of_week) === weekdayOf(d.date))
      return { date: d.date, weekday: d.weekday, status: d.status, open: normaliseTime(row?.open_time), close: normaliseTime(row?.close_time), holiday: holidays.get(d.date) ?? null }
    }),
    staff: input.staff.map(s => ({
      name: s.name,
      limits: plan.days.filter(d => d.status === 'open').flatMap(d => input.unavailable
        .filter(u => u.staff_member_id === s.id && unavailableOn(u, d.date))
        .map(u => `${d.weekday} ${unavailableWindow(u) ?? 'all day'}`)),
    })),
    leave: input.leave.filter(l => nameOf.has(l.staff_id)).map(l => ({ name: nameOf.get(l.staff_id) as string, from: l.start_date, to: l.end_date, status: l.status })),
    sales_weekdays: plan.days.filter(d => d.predicted_revenue !== null).map(d => d.weekday),
    min_cover: input.minCover ?? DEFAULT_MIN_COVER,
  }
}

/** TEAM-2 — people needed in each opening hour of a week, worked out by the scheduler itself so the roster and the auto-built week cannot disagree. Today counts, even once the doors are open. */
export async function peopleNeeded(businessId: string, week: string, opts: DraftOptions = {}): Promise<{ days: ScheduleResult['days']; shortest_hours: number | null; meal: (onSiteMin: number) => number; holidays: ScheduleResult['holidays']; /** TEAM-7 — what an hour of work is reckoned on, and whose figure it is. */ per_hour: ReturnType<typeof salesPerWorkHour> }> {
  const { input } = await loadScheduleInput(businessId, week, opts), plan = scheduleWeek({ ...input, fromDate: undefined, staff: [], booked: [], away: [], steady: undefined })
  return { per_hour: salesPerWorkHour(input), days: plan.days, holidays: plan.holidays, shortest_hours: input.limits?.minShiftHours ?? null, meal: m => input.limits?.mealMinutes?.(m) ?? 0 }
}
