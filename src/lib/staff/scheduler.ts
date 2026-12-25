/**
 * ROSTER-ONE — THE ONE SCHEDULER. Code places every shift; no model is asked.
 *
 * Used by "Generate roster", "Auto-schedule this week", "Draft with Aria" (roster grid), the POS schedule
 * agent and the /roster skill when there is no earlier roster to roll forward. It replaced four model
 * prompts that each did their own hours, dates and cost.
 *
 * It decides WHO works WHEN. It never prices: hydrateShiftCosts (roster.ts → award-pay.ts) does that.
 *
 * WHERE EACH INPUT COMES FROM
 *   opening hours   business_hours (Settings), first and absolute: a day marked closed gets no shift, whatever
 *                   sales or a forecast say, and every shift sits inside the hours. A weekday with no row is
 *                   UNKNOWN: it stays empty and the owner is asked. Nothing is assumed from sales.
 *                   (23 Dec 2026: the old "at most 2 closed days" rail opened four days the owner had closed.)
 *   people needed   the higher of the minimum cover, pos_staffing_rules, and the venue's own average
 *                   sales for that weekday and hour ÷ sales per person. Fewer than MIN_SAMPLES trading
 *                   days for a weekday = no sales signal for it, and the text says so.
 *   public holidays on a day that would be open: left empty until the owner says the venue is trading.
 *
 * LIMITS (the strictest this repo or the candidate awards ask for; not an award-compliance statement)
 *   one shift a day · planned up to 8 paid hours, never over 10 on site · 30 min unpaid break past
 *   5 hours · 10 h between shifts (12 h where the retail award may apply), measured in real elapsed time
 *   so a daylight-saving night counts correctly · 38 h a week · 6 days a week.
 *
 * Pure: no database, no clock, no randomness beyond the injected id.
 */
import { addDaysYmd } from '@/lib/date-au'
import { normaliseTime, type HoursRow } from '@/lib/trading-hours'
import { auPublicHolidaysFor, isAuPublicHoliday, type AuState } from '@/lib/au-public-holidays'
import type { VerifiedAwardKind } from './award-pay'
import { isUnavailable, type LeaveRow, type Unavailability } from './roster-cover'
import { weekDatesFrom } from './schedule-week'
import { shiftInstant } from './roster-shape'
import type { ShiftEntry } from './roster'
import { whyKey, type Noticed, type WorkTask } from './auto-roster'

export const SLOT = 15
export const MAX_ON_SITE_MIN = 10 * 60
export const PLANNED_ON_SITE_MIN = 8 * 60 + 30
export const MIN_SHIFT_MIN = 3 * 60
export const BREAK_AFTER_MIN = 5 * 60
export const BREAK_MIN = 30
export const MAX_WEEK_HOURS = 38
export const PART_TIME_TARGET_HOURS = 25
export const MAX_DAYS = 6
export const PREFERRED_DAYS = 5
export const MIN_SAMPLES = 2
export const DEFAULT_MIN_COVER = 2
export const DEFAULT_SALES_PER_PERSON_HOUR = 150

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export interface SchedulePerson {
  id: string
  name: string
  color?: string | null
  position?: string | null
  employment_type?: string | null
  skills?: string[]
  /** TEAM-2 — the hours and shifts a week they want. A preference: work rules and cover come first. Omitted = not said. */
  wants?: { min: number | null; max: number | null; shifts: number | null } | null
}

/** Work the person already has (a hand-added shift, last Sunday's roster). Naive venue time. */
export interface BookedShift {
  staff_member_id: string
  start_time: string
  end_time: string
  break_minutes?: number
  area_id?: string | null
}

/** `area_id` set = what that one area needs; null or missing = the whole shop, as every rule was before areas could have their own. */
export interface StaffingRule { day_of_week: number; hour_of_day: number; min_staff: number; required_role?: string | null; area_id?: string | null }

/** Sales in venue time: average per trading day of that weekday, by hour. */
export interface SalesPattern {
  /** weekday (0 = Sunday) → hour → average dollars */
  byDowHour: Record<number, Record<number, number>>
  /** weekday → how many dates actually traded */
  tradedDays: Record<number, number>
}

export interface ForecastHint { date: string; predicted_revenue: number | null }

export interface ScheduleInput {
  weekStart: string
  timezone: string
  state: AuState
  awards: VerifiedAwardKind[]
  staff: SchedulePerson[]
  hours: HoursRow[]
  unavailable: Unavailability[]
  /** Approved leave blocks a day; pending leave is only mentioned. */
  leave: LeaveRow[]
  sales: SalesPattern
  forecast?: ForecastHint[]
  rules?: StaffingRule[]
  booked?: BookedShift[]
  /** TEAM-3 — work the same people have at another site. It takes up their time and rest, and covers nothing here. */
  away?: BookedShift[]
  /** TEAM-3 — what comes first once the work rules are met (team-rules.ts). Omitted = the long-standing fair spread. */
  priority?: { kind: 'balanced' | 'lowest_cost' | 'equal_hours' | 'past_pattern'; /** An ordinary weekday hour's wage in cents, by person. Missing = not known. */ hourCents?: Record<string, number>; /** How often each person worked each weekday lately. */ worked?: Record<string, Record<number, number>> }
  minCover?: number
  salesPerPersonHour?: number
  /** Public holidays the owner says the venue is open on. */
  openHolidays?: string[]
  /**
   * TEAM-3 — the award's own limits and the owner's wage target, from award-rules.ts and team-rules.ts. Anything left out
   * keeps the scheduler's long-standing value, which is never looser than any of the four awards.
   */
  limits?: ScheduleLimits
  /** Days before this venue date are over and are left alone. */
  fromDate?: string
  outletId?: string | null
  newId?: () => string
  /** TEAM-5 — jobs sales do not show (cleaning, deliveries, prep). On an open day they may start before opening or end after closing. */
  works?: WorkTask[]
  /** TEAM-7 — open shifts already waiting for someone, so an hour they fill is not opened twice. Naive venue time. */
  openNow?: Array<{ start_time: string; end_time: string; area_id?: string | null }>
  /** TEAM-7 — the shifts of people who mostly work while the shop is shut (night fill), from their own recent weeks: one for each weekday they usually do. `end` runs past 1440 into the next morning. They are given nights like these and never a day shift. */
  nights?: Record<string, NightShift[]>
  /** TEAM-7 — the shop's areas, and the one each person is mostly in, from their recent weeks. */
  areas?: Array<{ id: string; name: string }>
  usualArea?: Record<string, string>
  /** TEAM-7 — certificates that have run out, or will during the week (the newest of each kind). Nobody is drafted after the date; the owner can still put them on. */
  lapsed?: Array<{ staff_id: string; name: string; expiry: string }>
  /** TEAM-5 — steady hours: last week's shifts to start from (left out = start afresh), and contracted hours by person. */
  steady?: { last?: BookedShift[]; contract?: Record<string, number> }
  /** TEAM-5 — what Aria noticed the owner changes, when they said to use it. Work rules, leave and cover rules still come first. */
  noticed?: Array<Pick<Noticed, 'kind' | 'staff' | 'dow'>>
}

export interface ScheduleLimits {
  /** Hours off between one day's finish and the next start. */
  restHours?: number | null
  /** Most ordinary hours in a day; a drafted shift never runs past it (plus its meal break). */
  maxOrdinaryDayHours?: number | null
  /** Shortest shift the award pays for; a drafted shift is never shorter. */
  minShiftHours?: number | null
  /** Unpaid meal-break minutes a shift of this many minutes on site needs (award-rules.mealMinutesNeeded). */
  mealMinutes?: (onSiteMin: number) => number
  /** Wages as a share of sales the owner is aiming for (1 to 100), and the average ordinary wage an hour in cents. Both needed. */
  labourTargetPct?: number | null
  avgHourCents?: number | null
}

export type DayStatus = 'open' | 'closed' | 'holiday' | 'unknown_hours' | 'past'
export interface ScheduledDay {
  date: string
  weekday: string
  status: DayStatus
  open: string | null
  close: string | null
  /** null = no recent sales for this weekday. Never a stand-in figure. */
  predicted_revenue: number | null
  recommended_staff: number
  /** TEAM-2 — people needed in each opening hour, and what that came from. Missing when the day is not open. */
  needs?: Array<{ hour: number; people: number; role: string | null; why: 'rule' | 'sales' | 'minimum' | 'work' }>
  /** TEAM-7 — people each area needs, by hour, for areas with rules of their own. An area that is not here has said nothing: unknown, not none. */
  areas?: Array<{ area_id: string; hour: number; people: number }>
}
export interface NightShift { dow: number; start: number; end: number; break_minutes: number }
/** TEAM-7 — a shift nobody could be put on, in whole hours, long enough to offer. */
export interface Opening { date: string; start: string; end: string; break_minutes: number; area_id: string | null }
export interface CoverGap { date: string; from: string; to: string; short_by: number; nobody: boolean; /** TEAM-5 — in words, with who was looked at. */ why: string }
export type DraftedShift = Omit<ShiftEntry, 'cost_cents'>

export interface ScheduleResult {
  shifts: DraftedShift[]
  days: ScheduledDay[]
  gaps: CoverGap[]
  openings: Opening[]
  basis: 'sales' | 'opening_hours'
  holidays: Array<{ date: string; name: string; rostered: boolean }>
  reasoning: string
  warnings: string[]
  total_hours: number
}

export const hhmm = (min: number): string =>
  min >= 1440 ? '23:59' : String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0')
const minutes = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
export const weekdayOf = (date: string): number => new Date(date + 'T12:00:00Z').getUTCDay()
export const dayLabel = (date: string): string =>
  `${DAY_NAMES[weekdayOf(date)].slice(0, 3)} ${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`
const list = (xs: string[]): string => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

export const breakFor = (onSiteMin: number): number => (onSiteMin > BREAK_AFTER_MIN ? BREAK_MIN : 0)

/** How far either side of someone's agreed hours the builder may land. */
export const AGREED_SLACK_HOURS = 2
type Refusal = 'nights' | 'asked_leave' | 'agreed_hours' | 'certificate' | 'leave' | 'unavailable' | 'already_working' | 'rest' | 'week_hours' | 'week_days' | 'too_long'
const REFUSAL_TEXT: Record<Refusal, string> = {
  nights: 'on nights', asked_leave: 'has asked for leave', agreed_hours: 'at their agreed hours', certificate: 'a certificate has run out', leave: 'on approved leave', unavailable: 'not available', already_working: 'already working that day',
  rest: 'too little rest between shifts', week_hours: `at ${MAX_WEEK_HOURS} hours`, week_days: `at ${MAX_DAYS} days`, too_long: 'shift too long',
}

interface Placed { date: string; start: number; end: number; startMs: number; endMs: number; paidMin: number; drafted: boolean; id: string; /** How it came to be there. */ from?: 'last_week' | 'contract' | 'need' | 'nights'; /** Unpaid break, when it is not the ordinary one for that length. */ brk?: number; who?: string }
interface Person { s: SchedulePerson; placed: Placed[]; target: number }

interface OpenDay { date: string; dow: number; open: number; close: number; slots: number; need: number[]; cover: number[]; roles: Array<string | null>; why: Array<'rule' | 'sales' | 'minimum' | 'work'>; dollars: number[]; works: Array<{ name: string; from: number; to: number }>; /** People each area needs, by quarter hour. */ areas: Map<string, number[]> }

function openingFor(dow: number, hours: HoursRow[]): { open: number; close: number } | 'closed' | null {
  const row = hours.find(h => Number(h.day_of_week) === dow)
  if (row?.is_closed) return 'closed'
  const o = normaliseTime(row?.open_time), c = normaliseTime(row?.close_time)
  if (o && c && minutes(c) > minutes(o)) return { open: minutes(o), close: minutes(c) === 1439 ? 1440 : minutes(c) }
  return null
}

const sum = (o: Record<number, number> | undefined) => Object.values(o ?? {}).reduce((a, b) => a + b, 0)

/** How many dollars of sales an hour one person is reckoned on, and whose figure that is: the owner's own, their wage target turned into one, or the app's standard. */
export function salesPerWorkHour(input: Pick<ScheduleInput, 'salesPerPersonHour' | 'limits'>): { dollars: number; from: 'own' | 'target' | 'standard' } {
  const l = input.limits ?? {}
  if (input.salesPerPersonHour && input.salesPerPersonHour > 0) return { dollars: input.salesPerPersonHour, from: 'own' }
  // The owner's wage target turns into "one person per $X of sales an hour": X = the average wage an hour ÷ the target share.
  if (l.labourTargetPct && l.avgHourCents && l.labourTargetPct > 0 && l.avgHourCents > 0) return { dollars: (l.avgHourCents / 100) / (l.labourTargetPct / 100), from: 'target' }
  return { dollars: DEFAULT_SALES_PER_PERSON_HOUR, from: 'standard' }
}

export function scheduleWeek(input: ScheduleInput): ScheduleResult {
  const { timezone, staff, sales } = input
  const week = weekDatesFrom(input.weekStart)
  const minCover = Math.max(1, Math.round(input.minCover ?? DEFAULT_MIN_COVER))
  // TEAM-3 — the award's limits where they are known. Each one only ever tightens the scheduler's own.
  const lim = input.limits ?? {}
  const MIN_SHIFT_MIN = Math.max(3 * 60, Math.round((lim.minShiftHours ?? 0) * 60))
  const mealFor = lim.mealMinutes
  const breakFor = (onSiteMin: number): number => Math.max(onSiteMin > BREAK_AFTER_MIN ? BREAK_MIN : 0, mealFor ? mealFor(onSiteMin) : 0)
  const maxDayOnSite = lim.maxOrdinaryDayHours && lim.maxOrdinaryDayHours > 0 ? Math.round(lim.maxOrdinaryDayHours * 60) : null
  const MAX_ON_SITE_MIN = maxDayOnSite != null ? Math.min(10 * 60, maxDayOnSite + breakFor(maxDayOnSite + BREAK_MIN)) : 10 * 60
  const PLANNED_ON_SITE_MIN = Math.min(8 * 60 + 30, MAX_ON_SITE_MIN)
  const { dollars: perPerson, from: perPersonFrom } = salesPerWorkHour(input)
  const restMs = (lim.restHours && lim.restHours > 0 ? lim.restHours : input.awards.includes('retail') || input.awards.length === 0 ? 12 : 10) * 3_600_000
  const newId = input.newId ?? (() => crypto.randomUUID())
  const approved = input.leave.filter(l => l.status === 'approved')
  const holidayName = new Map(auPublicHolidaysFor(input.state).map(h => [h.date, h.name]))
  const instant = (date: string, min: number) =>
    shiftInstant((min >= 1440 ? addDaysYmd(date, 1) : date) + 'T' + (min >= 1440 ? hhmm(min - 1440) : hhmm(min)), timezone).getTime()

  // ── 1. The days ────────────────────────────────────────────────────────────────────────────
  const days: ScheduledDay[] = []
  const open: OpenDay[] = []
  // TEAM-7 — an area's own needs are kept apart from the whole shop's: a rule for one area is never read as a rule for the shop.
  const shopRules = (input.rules ?? []).filter(r => !r.area_id), areaRules = (input.rules ?? []).filter(r => r.area_id)
  const holidays: ScheduleResult['holidays'] = []
  const unknownHolidayDays: string[] = []
  for (const date of week) {
    const dow = weekdayOf(date)
    const enough = (sales.tradedDays[dow] ?? 0) >= MIN_SAMPLES
    const base = { date, weekday: DAY_NAMES[dow], predicted_revenue: null as number | null, recommended_staff: 0, open: null as string | null, close: null as string | null }
    if (input.fromDate && date < input.fromDate) { days.push({ ...base, status: 'past' }); continue }
    const hours = openingFor(dow, input.hours)
    if (hours === 'closed') { days.push({ ...base, status: 'closed' }); continue }
    if (!hours) { days.push({ ...base, status: 'unknown_hours' }); continue }
    const isHoliday = isAuPublicHoliday(date, input.state)
    if (isHoliday === true) {
      const rostered = (input.openHolidays ?? []).includes(date)
      holidays.push({ date, name: holidayName.get(date) ?? 'Public holiday', rostered })
      if (!rostered) { days.push({ ...base, status: 'holiday' }); continue }
    }
    if (isHoliday === null) unknownHolidayDays.push(date)

    // The forecast on screen scales this weekday's own pattern; it never creates demand from nothing.
    const daySales = sum(sales.byDowHour[dow])
    const hint = input.forecast?.find(f => f.date === date)?.predicted_revenue
    const scale = enough && daySales > 0 && hint != null && hint > 0 ? Math.min(2, Math.max(0.5, hint / daySales)) : 1
    const works = (input.works ?? []).filter(w => w.days.includes(dow)).map(w => ({ ...w, a: minutes(w.from), z: w.to === '24:00' ? 1440 : minutes(w.to) }))
    const from = Math.min(hours.open, ...works.map(w => w.a)), to = Math.max(hours.close, ...works.map(w => w.z))
    const more = (input.noticed ?? []).filter(n => n.dow === dow && !n.staff).reduce((a, n) => a + (n.kind === 'more' ? 1 : n.kind === 'fewer' ? -1 : 0), 0)
    const slots = Math.ceil((to - from) / SLOT), why: OpenDay['why'] = [], dollars: number[] = []
    const need: number[] = [], roles: Array<string | null> = [], needs: NonNullable<ScheduledDay['needs']> = []
    const inAreas = new Map([...new Set(areaRules.map(r => r.area_id!))].map(id => [id, new Map(areaRules.filter(r => r.area_id === id && Number(r.day_of_week) === dow).map(r => [Number(r.hour_of_day), Number(r.min_staff) || 0]))]))
    for (let i = 0; i < slots; i++) {
      const at = from + i * SLOT, hour = Math.floor(at / 60), trading = at >= hours.open && at < hours.close, jobs = works.filter(w => at >= w.a && at < w.z)
      const rules = shopRules.filter(r => Number(r.day_of_week) === dow && Number(r.hour_of_day) === hour)
      const ruled = Math.max(0, ...rules.map(r => Number(r.min_staff) || 0))
      const demand = enough ? Math.ceil(((sales.byDowHour[dow]?.[hour] ?? 0) * scale) / perPerson - 1e-9) : 0
      // Jobs come on top of the people the shop needs. What Aria noticed moves the sales figure only: never below the minimum or a cover rule.
      const byArea = [...inAreas.values()].reduce((a, m) => a + (m.get(hour) ?? 0), 0)   // the shop needs at least what its areas need between them
      const shop = trading ? Math.max(minCover, ruled, byArea, demand > 0 || more > 0 ? Math.max(demand, minCover) + more : 0) : 0
      need.push(shop + jobs.reduce((a, w) => a + w.people, 0))
      why.push(jobs.length && !trading ? 'work' : Math.max(ruled, byArea) > 0 && Math.max(ruled, byArea) >= shop ? 'rule' : demand > 0 && demand >= shop - Math.max(0, more) && shop > minCover ? 'sales' : 'minimum')
      dollars.push(enough ? Math.round((sales.byDowHour[dow]?.[hour] ?? 0) * scale) : 0)
      roles.push((trading ? rules.find(r => r.required_role)?.required_role : null) ?? jobs.find(w => w.role)?.role ?? null)
      const n = needs.find(x => x.hour === hour)
      if (!n) needs.push({ hour, people: need[i], role: roles[i], why: why[i] })
      else if (need[i] > n.people) Object.assign(n, { people: need[i], role: roles[i] ?? n.role, why: why[i] })
    }
    open.push({ date, dow, open: from, close: to, slots, need, cover: need.map(() => 0), roles, why, dollars, works: works.map(w => ({ name: w.name, from: w.a, to: w.z })), areas: new Map([...inAreas].map(([id, m]) => [id, need.map((_, i) => { const at = from + i * SLOT; return at >= hours.open && at < hours.close ? m.get(Math.floor(at / 60)) ?? 0 : 0 })])) })
    days.push({
      ...base, status: 'open', open: hhmm(hours.open), close: hhmm(hours.close),
      predicted_revenue: enough ? Math.round(daySales * scale) : null, recommended_staff: Math.max(...need), needs,
      ...(inAreas.size ? { areas: [...inAreas].flatMap(([area_id, m]) => needs.map(n => ({ area_id, hour: n.hour, people: m.get(n.hour) ?? 0 }))) } : {}),
    })
  }

  // ── 2. The people, and the work they already have ──────────────────────────────────────────
  const people: Person[] = [...staff].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map(s => ({ s, placed: [], target: s.wants?.max ?? Math.max(input.steady?.contract?.[s.id] ?? 0, s.employment_type === 'full_time' ? MAX_WEEK_HOURS : Math.max(PART_TIME_TARGET_HOURS, s.wants?.min ?? 0)) }))
  // TEAM-7 — agreed hours are the target both ways. A day of approved leave is a fifth of the week already given, up to five.
  const leaveDays = (p: Person) => Math.min(5, week.filter(d => approved.some(l => l.staff_id === p.s.id && d >= l.start_date && d <= l.end_date)).length)
  const contractOf = (p: Person) => { const c = input.steady?.contract?.[p.s.id]; return c == null ? null : +(c * (1 - leaveDays(p) / 5)).toFixed(2) }
  const habit = (p: Person, dow: number, kind: 'avoid' | 'prefer') => (input.noticed ?? []).some(n => n.kind === kind && n.staff === p.s.id && n.dow === dow)
  for (const [b, here] of [...(input.booked ?? []).map(x => [x, true] as const), ...(input.away ?? []).map(x => [x, false] as const)]) {
    const p = people.find(x => x.s.id === b.staff_member_id)
    const date = b.start_time.slice(0, 10)
    const start = minutes(b.start_time.slice(11, 16))
    const spanMin = (Date.parse(b.end_time.slice(0, 16) + ':00Z') - Date.parse(b.start_time.slice(0, 16) + ':00Z')) / 60_000
    if (!p || !(spanMin > 0)) continue
    p.placed.push({
      date, start, end: start + spanMin, drafted: false, id: '', paidMin: Math.max(0, spanMin - (b.break_minutes ?? 0)),
      startMs: shiftInstant(b.start_time, timezone).getTime(), endMs: shiftInstant(b.end_time, timezone).getTime(),
    })
    const d = here ? open.find(o => o.date === date) : undefined
    if (d) mark(d, start, start + spanMin, 1)
  }
  const inWeek = (p: Person) => p.placed.filter(x => x.date >= week[0] && x.date <= week[6])
  const paidMin = (p: Person) => inWeek(p).reduce((a, x) => a + x.paidMin, 0)
  const dayCount = (p: Person) => new Set(inWeek(p).map(x => x.date)).size

  function mark(d: OpenDay, start: number, end: number, by: number) {
    for (let i = 0; i < d.slots; i++) {
      const s = d.open + i * SLOT
      if (s >= start && s < end) d.cover[i] += by
    }
  }

  const nightsOf = (p: Person) => (input.nights?.[p.s.id]?.length ? input.nights[p.s.id] : null)
  /** At least half of it while the shop is shut. */
  const atNight = (date: string, start: number, end: number) => { const d = open.find(o => o.date === date); return !!d && Math.max(0, Math.min(end, d.close) - Math.max(start, d.open)) * 2 <= end - start }
  /** Leave they have asked for and nobody has answered: other people go first. */
  const asksOff = (p: Person, date: string) => input.leave.some(l => l.status === 'pending' && l.staff_id === p.s.id && date >= l.start_date && date <= l.end_date)
  const lapsedOn = (p: Person, date: string) => (input.lapsed ?? []).find(c => c.staff_id === p.s.id && date > c.expiry.slice(0, 10))
  /** Why this person cannot work this shift, or null when they can. `ignore` = their shift being changed. */
  function refusal(p: Person, date: string, start: number, end: number, ignore?: Placed): Refusal | null {
    const others = p.placed.filter(x => x !== ignore)
    if (end - start > MAX_ON_SITE_MIN) return 'too_long'
    if (approved.some(l => l.staff_id === p.s.id && date >= l.start_date && date <= l.end_date)) return 'leave'
    if (lapsedOn(p, date)) return 'certificate'
    if (nightsOf(p) && !atNight(date, start, end)) return 'nights'
    if (isUnavailable(input.unavailable, p.s.id, date, hhmm(start), end >= 1440 ? '24:00' : hhmm(end))) return 'unavailable'
    if (end > 1440 && isUnavailable(input.unavailable, p.s.id, addDaysYmd(date, 1), '00:00', hhmm(end - 1440))) return 'unavailable'
    if (others.some(x => x.date === date)) return 'already_working'
    const s = instant(date, start), e = instant(date, end)
    if (others.some(x => (s >= x.endMs ? s - x.endMs : x.startMs - e) < restMs)) return 'rest'
    const mine = others.filter(x => x.date >= week[0] && x.date <= week[6])
    if (mine.reduce((a, x) => a + x.paidMin, 0) + (end - start) - breakFor(end - start) > MAX_WEEK_HOURS * 60) return 'week_hours'
    const c = contractOf(p)
    if (c !== null && mine.reduce((a, x) => a + x.paidMin, 0) + (end - start) - breakFor(end - start) > (c + AGREED_SLACK_HOURS) * 60) return 'agreed_hours'
    if (new Set(mine.map(x => x.date)).size + 1 > MAX_DAYS) return 'week_days'
    return null
  }

  function place(p: Person, d: OpenDay, start: number, end: number, from: NonNullable<Placed['from']>, who: string) {
    p.placed.push({ from, who,
      date: d.date, start, end, startMs: instant(d.date, start), endMs: instant(d.date, end),
      paidMin: end - start - breakFor(end - start), drafted: true, id: newId(),
    })
    mark(d, start, end, 1)
  }

  const hasRole = (p: Person, role: string) => {
    const r = role.trim().toLowerCase()
    return (p.s.position ?? '').trim().toLowerCase() === r || (p.s.skills ?? []).some(k => k.trim().toLowerCase() === r)
  }

  /** Cover one unbroken short stretch [from, to) as far as one shift goes. Returns the slot to look from next. */
  function fill(d: OpenDay, from: number, to: number): number {
    const run = to - from
    const parts = Math.ceil(run / PLANNED_ON_SITE_MIN)
    const least = Math.min(MIN_SHIFT_MIN, d.close - d.open)
    let len = Math.max(least, Math.ceil(run / parts / SLOT) * SLOT)
    let start = from
    if (start + len > d.close) start = Math.max(d.open, d.close - len)
    len = Math.min(len, d.close - start)
    const role = d.roles[Math.floor((from - d.open) / SLOT)]
    const wantRole = role && !people.some(p => hasRole(p, role) && p.placed.some(x => x.date === d.date && x.start <= from && x.end > from))
    let best: { p: Person; end: number; key: number[] } | null = null, free = 0
    for (const p of people) {
      for (let end = start + len; end - start >= least && end > from; end -= SLOT) {
        if (refusal(p, d.date, start, end)) continue
        free++
        const after = paidMin(p) / 60 / p.target
        const skill = wantRole && !hasRole(p, role as string) ? 1 : 0, full = after >= 1 || dayCount(p) >= (p.s.wants?.shifts ?? PREFERRED_DAYS) ? 1 : 0, kind = input.priority?.kind
        // Hours wanted: past their most is as good as full; short of their least comes first. Nobody has said = everyone is equal, as before.
        const w = p.s.wants, would = (paidMin(p) + end - start - breakFor(end - start)) / 60
        const past = w?.max != null && would > w.max + 1e-9 ? 1 : 0, owed = w?.min != null && paidMin(p) / 60 < w.min && !past ? 0 : 1
        const c = contractOf(p), steady = [habit(p, d.dow, 'avoid') ? 1 : 0, c !== null && paidMin(p) / 60 < c ? 0 : 1, habit(p, d.dow, 'prefer') ? 0 : 1]
        const usual = kind === 'lowest_cost' ? [skill, input.priority?.hourCents?.[p.s.id] ?? 1e9, past, owed, -(end - start), after, dayCount(p)]
          : kind === 'equal_hours' ? [skill, paidMin(p), past, owed, -(end - start), dayCount(p), 0]
            : kind === 'past_pattern' ? [skill, full, -(input.priority?.worked?.[p.s.id]?.[d.dow] ?? 0), past, owed, -(end - start), after]
              : [skill, Math.max(full, past), owed, -(end - start), after, dayCount(p)]
        const key = [usual[0], asksOff(p, d.date) ? 1 : 0, ...steady, ...usual.slice(1)]   // the job first, then whoever has not asked for that day off, then steady hours, then the owner's own order
        if (!best || compare(key, best.key) < 0) best = { p, end, key }
        break
      }
    }
    if (!best) return from + SLOT
    place(best.p, d, start, best.end, 'need', whoWords(best.p, d, free, wantRole ? role : null))
    return best.end
  }

  /** Why this person. Only what the choice was made on. */
  function whoWords(p: Person, d: OpenDay, free: number, role: string | null): string {
    const first = p.s.name.split(' ')[0], c = contractOf(p), h = +(paidMin(p) / 60).toFixed(1), w = p.s.wants, kind = input.priority?.kind
    if (free === 1) return `${first} is the only one free then.`
    if (role && hasRole(p, role)) return `${first} can do ${role}.`
    if (c !== null && h < c) return `${first} was on ${h} of ${c} contracted hours.`
    if (habit(p, d.dow, 'prefer')) return `You usually put ${first} on that day.`
    if (kind === 'lowest_cost' && input.priority?.hourCents?.[p.s.id]) return `${first} costs least of the ${free} people free.`
    if (kind === 'equal_hours') return `${first} had the fewest hours of the ${free} people free.`
    if (kind === 'past_pattern' && input.priority?.worked?.[p.s.id]?.[d.dow]) return `${first} usually works ${DAY_NAMES[d.dow]}s.`
    if (w?.min != null && h < w.min) return `${first} asked for ${w.min} hours and was on ${h}.`
    return `${first} is free and had room in the week, at ${h} hours.`
  }

  // ── 2b. Steady hours: last week's shifts first, where the day is open, the person still can, and somebody is needed. ──
  const least = (d: OpenDay) => Math.min(MIN_SHIFT_MIN, d.close - d.open)
  for (const b of [...(input.steady?.last ?? [])].sort((a, z) => Number(!!input.steady?.contract?.[z.staff_member_id]) - Number(!!input.steady?.contract?.[a.staff_member_id]) || a.start_time.localeCompare(z.start_time) || a.staff_member_id.localeCompare(z.staff_member_id))) {
    const p = people.find(x => x.s.id === b.staff_member_id), d = open.find(o => o.date === addDaysYmd(b.start_time.slice(0, 10), 7)), a = minutes(b.start_time.slice(11, 16)), z = minutes(b.end_time.slice(11, 16))
    if (!p || !d || b.end_time.slice(0, 10) !== b.start_time.slice(0, 10) || a < d.open || z > d.close || z - a < least(d) || habit(p, d.dow, 'avoid') || refusal(p, d.date, a, z)) continue
    if (asksOff(p, d.date)) continue   // somebody else first: they are looked at again when the day is filled
    if (p.s.wants?.max != null && (paidMin(p) + z - a - breakFor(z - a)) / 60 > p.s.wants.max + 1e-9) continue
    const slots = d.need.map((_, i) => i).filter(i => d.open + i * SLOT >= a && d.open + i * SLOT < z)
    if (slots.filter(i => d.cover[i] < d.need[i]).length * 2 < slots.length) continue   // mostly covered already: it would only add cost
    place(p, d, a, z, 'last_week', `${p.s.name.split(' ')[0]} worked the same day and times last week.`)
  }
  
  // ── 2c. TEAM-7 — people who work nights get nights, on the weekdays and at the times of their own recent weeks. The shop's opening hours say
  //        nothing about how many are needed then, so nobody else is put there and no hour is called short. ──
  const placeNight = (p: Person, d: OpenDay, n: NightShift): boolean => {
    if (asksOff(p, d.date) || refusal(p, d.date, n.start, n.end)) return false
    const brk = Math.max(n.break_minutes, breakFor(n.end - n.start)), of = `${hhmm(n.start)} to ${hhmm(n.end % 1440)}`
    place(p, d, n.start, n.end, 'nights', n.dow === d.dow ? `${p.s.name.split(' ')[0]} usually works ${of} on ${DAY_NAMES[d.dow]}s.` : `${p.s.name.split(' ')[0]} works nights, usually ${of}.`)
    const x = p.placed[p.placed.length - 1]; x.brk = brk; x.paidMin = n.end - n.start - brk
    return true
  }
  for (const p of people) for (const d of [...open].sort((a, b) => a.date.localeCompare(b.date))) { const n = nightsOf(p)?.find(x => x.dow === d.dow); if (n) placeNight(p, d, n) }

  // ── 3. Fill in layers: one person everywhere first, then two, … so a short team is spread, and the
  //       hardest-to-staff day is filled first within a layer. ───────────────────────────────────
  const canWorkDay = (d: OpenDay) => people.filter(p => {
    for (let s = d.open; s + Math.min(MIN_SHIFT_MIN, d.close - d.open) <= d.close; s += SLOT * 4) {
      if (!refusal(p, d.date, s, s + Math.min(MIN_SHIFT_MIN, d.close - d.open))) return true
    }
    return false
  }).length
  const layers = Math.min(Math.max(0, ...open.flatMap(d => d.need)), people.length)
  const order = open.map(d => ({ d, free: canWorkDay(d) })).sort((a, b) => a.free - b.free || a.d.date.localeCompare(b.d.date)).map(x => x.d)
  const short = (d: OpenDay, i: number, layer: number) => d.cover[i] < Math.min(layer, d.need[i])
  for (let layer = 1; layer <= layers; layer++) {
    for (const d of order) {
      for (let i = 0; i < d.slots;) {
        if (!short(d, i, layer)) { i++; continue }
        let j = i
        while (j < d.slots && short(d, j, layer)) j++
        const next = fill(d, d.open + i * SLOT, Math.min(d.close, d.open + j * SLOT))
        i = Math.max(i + 1, Math.ceil((next - d.open) / SLOT))
      }
      if (layer === 1) for (const p of people) stretch(p, d)
    }
  }

  // ── 3b. Contracted hours are owed whether the shop is busy or not, so anyone still short is given the shift that overlaps others least. ──
  /** `from` = how short they have to be for another shift to be worth it. The shift is never shorter than the shortest one allowed. */
  const topUp = (p: Person, from: number) => {
    const c = contractOf(p)
    const nights = nightsOf(p)
    if (nights) {   // another night of the kind they usually do, on a day they are not on yet
      for (const d of [...open].sort((a, b) => a.date.localeCompare(b.date))) if (c !== null && c * 60 - paidMin(p) >= from) placeNight(p, d, nights.find(n => n.dow === d.dow) ?? nights[0])
      return
    }
    while (c !== null && c * 60 - paidMin(p) >= from) {
      const left = Math.max(MIN_SHIFT_MIN, c * 60 - paidMin(p)), span = Math.floor(Math.min(left > BREAK_AFTER_MIN ? left + breakFor(left) : left, PLANNED_ON_SITE_MIN) / SLOT) * SLOT
      let pick: { d: OpenDay; a: number; z: number; key: number[] } | null = null
      for (const d of open) for (let a = d.open; a + Math.min(span, d.close - d.open) <= d.close; a += SLOT * 2) {
        const z = a + Math.min(span, d.close - d.open)
        if (z - a < MIN_SHIFT_MIN || asksOff(p, d.date) || refusal(p, d.date, a, z)) continue
        let over = 0
        for (let i = 0; i < d.slots; i++) { const t = d.open + i * SLOT; if (t >= a && t < z) over += d.cover[i] - d.need[i] }
        const key = [habit(p, d.dow, 'avoid') ? 1 : 0, -(z - a), over]
        if (!pick || compare(key, pick.key) < 0) pick = { d, a, z, key }
      }
      if (!pick) break
      place(p, pick.d, pick.a, pick.z, 'contract', `${p.s.name.split(' ')[0]} is contracted for ${c} hours and was on ${+(paidMin(p) / 60).toFixed(1)}.`)
    }
  }
  for (const p of people) topUp(p, MIN_SHIFT_MIN)

  const usualBreak = breakFor
  // ── 3c. TEAM-7 — still short, and no day left to add (a week with public holidays): the shifts they have are made longer, up to a planned
  //        day, first where that covers a need and last where the shop is already full. A shift the owner put in is never changed. ──
  for (const p of people) {
    const c = contractOf(p)
    while (c !== null && c * 60 - paidMin(p) >= SLOT) {
      const left = c * 60 - paidMin(p); let pick: { d: OpenDay; x: Placed; a: number; z: number; paid: number; key: number[] } | null = null
      for (const x of inWeek(p)) {
        const d = x.drafted ? open.find(o => o.date === x.date) : undefined, night = x.from === 'nights'; if (!d || asksOff(p, x.date)) continue
        const breakFor = (m: number) => Math.max(night ? x.brk ?? 0 : 0, usualBreak(m))
        for (const by of [SLOT, SLOT * 4]) for (const [a, z] of [[x.start, x.end + by], [x.start - by, x.end]]) {
          const paid = z - a - breakFor(z - a), gain = paid - x.paidMin   // passing five hours brings a break, so a quarter of an hour can be a loss
          if (gain <= 0 || gain > left || (!night && (a < d.open || z > d.close)) || z - a > PLANNED_ON_SITE_MIN || refusal(p, d.date, a, z, x)) continue
          const i = Math.floor(((z > x.end ? x.end : a) - d.open) / SLOT)
          const key = [(d.cover[i] ?? 0) - (d.need[i] ?? 0), x.paidMin, by]
          if (!pick || compare(key, pick.key) < 0) pick = { d, x, a, z, paid, key }
        }
      }
      if (!pick) break
      const { d, x, a, z, paid } = pick
      mark(d, x.start, x.end, -1); Object.assign(x, { start: a, end: z, startMs: instant(d.date, a), endMs: instant(d.date, z), paidMin: paid }); mark(d, a, z, 1)
      if (x.from === 'last_week') Object.assign(x, { from: 'contract', who: `${p.s.name.split(' ')[0]} worked that day last week, and it is longer now to reach the ${c} hours in their contract.` })
    }
  }

  // ── 3d. Still more than two hours short after that: one more shift, the shortest there is, lands them within two hours over instead. ──
  for (const p of people) topUp(p, AGREED_SLACK_HOURS * 60 + 1)

  // ── 3e. Somebody is still on a day they have asked to have off. By now everyone's week is known, so it is offered to the others once more:
  //        whoever can do all of it takes it. If nobody can, they stay on and it is said by name, below. ──
  const asked = () => people.flatMap(p => p.placed.filter(x => x.drafted && asksOff(p, x.date)).map(x => ({ p, x })))
  for (const { p, x } of asked()) {
    const d = open.find(o => o.date === x.date)!, to = people.filter(o => o !== p && !asksOff(o, x.date) && !refusal(o, x.date, x.start, x.end)).sort((a, b) => paidMin(a) / a.target - paidMin(b) / b.target || a.s.name.localeCompare(b.s.name))[0]
    if (!to) continue
    p.placed.splice(p.placed.indexOf(x), 1); mark(d, x.start, x.end, -1)
    place(to, d, x.start, x.end, 'need', `${p.s.name.split(' ')[0]} has asked for that day off, and ${to.s.name.split(' ')[0]} can do it.`)
  }

  /** Nobody free for the edge of a day: someone already on may stay longer, up to 10 hours on site. */
  function stretch(p: Person, d: OpenDay) {
    const x = p.placed.find(y => y.drafted && y.date === d.date)
    if (!x || x.from === 'nights') return
    const at = (m: number) => Math.floor((m - d.open) / SLOT)
    const tryTo = (start: number, end: number) => {
      if (refusal(p, d.date, start, end, x)) return false
      mark(d, x.start, x.end, -1)
      Object.assign(x, { start, end, startMs: instant(d.date, start), endMs: instant(d.date, end), paidMin: end - start - breakFor(end - start) })
      mark(d, start, end, 1)
      return true
    }
    while (x.end < d.close && d.cover[at(x.end)] === 0 && tryTo(x.start, Math.min(d.close, x.end + SLOT))) { /* one slot at a time */ }
    while (x.start > d.open && d.cover[at(x.start - SLOT)] === 0 && tryTo(Math.max(d.open, x.start - SLOT), x.end)) { /* one slot at a time */ }
  }

  /** What the hours needed, and what stopped each person who is not on that day. */
  function gapWords(d: OpenDay, i: number, j: number, by: number): string {
    const a = Math.min(d.open + i * SLOT, Math.max(d.open, d.close - MIN_SHIFT_MIN)), z = Math.min(d.close, Math.max(d.open + j * SLOT, a + MIN_SHIFT_MIN)), why = new Map<string, string[]>()
    for (const p of people) {
      const r = refusal(p, d.date, a, Math.min(z, a + PLANNED_ON_SITE_MIN)), text = r ? REFUSAL_TEXT[r] : 'free, but only for part of it'
      why.set(text, [...(why.get(text) ?? []), p.s.name.split(' ')[0]])
    }
    return `${plural(d.need[i], 'person', 'people')} needed ${needWords(d, i)}, ${by} short. ${people.length ? [...why].map(([t, names]) => `${list(names)}: ${t}`).join('. ') : 'Nobody is on your team list'}.`
  }
  /** Where the number of people came from, for one quarter hour. */
  function needWords(d: OpenDay, i: number): string {
    const at = d.open + i * SLOT, jobs = d.works.filter(w => at >= w.from && at < w.to).map(w => w.name)
    const shop = d.why[i] === 'rule' ? 'by your cover rule' : d.why[i] === 'sales' ? `for sales of about $${d.dollars[i]} in that hour` : d.why[i] === 'work' ? '' : `to keep at least ${minCover} on`
    return [shop, jobs.length ? `${shop ? 'and ' : ''}for ${list(jobs)}` : ''].filter(Boolean).join(' ')
  }
  function shiftWords(d: OpenDay, x: Placed): string {
    if (x.from === 'nights') return x.who ?? ''
    let top = -1
    for (let i = 0; i < d.slots; i++) { const t = d.open + i * SLOT; if (t >= x.start && t < x.end && (top < 0 || d.need[i] > d.need[top])) top = i }
    const need = top < 0 ? '' : `${plural(d.need[top], 'person', 'people')} needed at ${hhmm(d.open + top * SLOT)} ${needWords(d, top)}.`
    return [x.who, x.from === 'contract' ? 'The shop was already covered then.' : need].filter(Boolean).join(' ')
  }

  /** Why somebody could not be brought up to their agreed hours: what stopped them on each open day they are not on. */
  function whyShort(p: Person): string {
    const why = new Map<string, string[]>()
    for (const d of [...open].sort((a, b) => a.date.localeCompare(b.date))) {
      if (p.placed.some(x => x.date === d.date)) continue
      const tried: Refusal[] = asksOff(p, d.date) ? ['asked_leave'] : [], n = nightsOf(p)?.find(x => x.dow === d.dow) ?? nightsOf(p)?.[0]
      if (n) { const r = refusal(p, d.date, n.start, n.end); if (r) tried.push(r) } else for (let a = d.open; a + least(d) <= d.close; a += SLOT * 2) { const r = refusal(p, d.date, a, a + least(d)); if (r) tried.push(r) }
      const top = (['certificate', 'leave', 'asked_leave', 'unavailable', 'rest', 'week_days', 'week_hours'] as const).find(k => tried.includes(k))
      if (top) why.set(REFUSAL_TEXT[top], [...(why.get(REFUSAL_TEXT[top]) ?? []), dayLabel(d.date).slice(0, 3)])
    }
    const shut = 7 - open.length, on = dayCount(p)
    return [...[...why].map(([t, ds]) => `${t} on ${list(ds)}`), shut > 1 ? `${shut} days are not open to roster` : '', on ? `the ${plural(on, 'day')} they are on ${on === 1 ? 'is' : 'are'} as long as the rules and their times allow` : ''].filter(Boolean).join('; ').replace(/^./, c => c.toUpperCase()) + '.'
  }

  // ── 4. What could not be covered, in the owner's words ─────────────────────────────────────
  const gaps: CoverGap[] = []
  for (const d of [...open].sort((a, b) => a.date.localeCompare(b.date))) {
    for (let i = 0; i < d.slots;) {
      const by = d.need[i] - d.cover[i]
      if (by <= 0) { i++; continue }
      const nobody = d.cover[i] === 0
      let j = i
      while (j < d.slots && d.need[j] - d.cover[j] === by && (d.cover[j] === 0) === nobody) j++
      gaps.push({ date: d.date, from: hhmm(d.open + i * SLOT), to: hhmm(Math.min(d.close, d.open + j * SLOT)), short_by: by, nobody, why: gapWords(d, i, j, by) })
      i = j
    }
  }

  // ── 4b. TEAM-7 — which area each new shift is for: the person's usual one, or, once an area has needs of its own, where it covers most of what
  //        is missing, their usual area first among equals. Nobody's usual area is guessed: with none on file the shift has none. ──
  const areaOf = new Map<string, string>(), areaCover = new Map<OpenDay, Map<string, number[]>>()
  const spanOf = (d: OpenDay, a: number, z: number) => d.need.map((_, i) => i).filter(i => d.open + i * SLOT >= a && d.open + i * SLOT < z)
  const minsOf = (x: { start_time: string; end_time: string }) => { const a = minutes(x.start_time.slice(11, 16)); return [a, a + (Date.parse(x.end_time.slice(0, 16) + 'Z') - Date.parse(x.start_time.slice(0, 16) + 'Z')) / 60_000] as const }
  for (const d of open) {
    const cover = new Map([...d.areas.keys()].map(id => [id, d.need.map(() => 0)])); areaCover.set(d, cover)
    for (const b of [...(input.booked ?? []), ...(input.openNow ?? [])]) { const c = b.area_id && b.start_time.startsWith(d.date) ? cover.get(b.area_id) : undefined; if (c) { const [a, z] = minsOf(b); for (const i of spanOf(d, a, z)) c[i]++ } }
    const mine = people.flatMap(p => p.placed.filter(x => x.drafted && x.date === d.date).map(x => ({ p, x }))).sort((a, b) => a.x.start - b.x.start || a.p.s.name.localeCompare(b.p.s.name))
    for (const { p, x } of mine) {
      const usual = input.usualArea?.[p.s.id], fits = [...d.areas].map(([id, need]) => ({ id, n: spanOf(d, x.start, x.end).filter(i => cover.get(id)![i] < need[i]).length + (id === usual ? .5 : 0) })).filter(f => f.n >= 1).sort((a, b) => b.n - a.n)[0]
      const id = fits?.id ?? usual; if (!id) continue
      areaOf.set(x.id, id); const c = cover.get(id); if (c) for (const i of spanOf(d, x.start, x.end)) c[i]++
    }
  }
  // ── 4c. TEAM-7 — every hour still short becomes a shift to offer: whole hours, no shorter than the award's shortest, no longer than a planned day. ──
  const openings: Opening[] = []
  for (const d of [...open].sort((a, b) => a.date.localeCompare(b.date))) {
    const total = d.cover.map((c, i) => d.need[i] - c)
    for (const o of input.openNow ?? []) if (o.start_time.startsWith(d.date)) { const [a, z] = minsOf(o); for (const i of spanOf(d, a, z)) total[i]-- }
    const offer = (lack: number[], area_id: string | null) => {
      for (let i = 0; i < d.slots;) {
        if (lack[i] <= 0) { i++; continue }
        let j = i; while (j < d.slots && lack[j] > 0) j++
        const top = Math.floor((d.close) / 60) * 60, size = Math.max(Math.ceil(MIN_SHIFT_MIN / 60) * 60, 0)
        let a = Math.max(d.open, Math.floor((d.open + i * SLOT) / 60) * 60), z = Math.min(d.close, Math.ceil((d.open + j * SLOT) / 60) * 60)
        z = Math.min(z, a + Math.floor(PLANNED_ON_SITE_MIN / 60) * 60)
        if (z - a < size) { z = Math.min(d.close, a + size); a = Math.max(d.open, Math.min(a, (z === d.close ? d.close : top) - size)) }
        openings.push({ date: d.date, start: hhmm(a), end: z >= 1440 ? '00:00' : hhmm(z), break_minutes: breakFor(z - a), area_id })
        for (const k of spanOf(d, a, z)) { lack[k]--; if (lack !== total) total[k]-- }
      }
    }
    for (const [id, need] of d.areas) offer(need.map((n, i) => n - areaCover.get(d)!.get(id)![i]), id)
    offer(total, null)
  }

  const areaName = (id: string | undefined) => input.areas?.find(a => a.id === id)?.name ?? null
  const shifts: DraftedShift[] = people.flatMap(p => p.placed.filter(x => x.drafted).map(x => ({
    id: x.id, staff_member_id: p.s.id, staff_name: p.s.name, staff_color: p.s.color || '#6366f1',
    outlet_id: input.outletId ?? null, area_id: areaOf.get(x.id) ?? null, area_name: areaName(areaOf.get(x.id)), role: p.s.position ?? null,
    start_time: `${x.date}T${hhmm(x.start)}:00`, end_time: x.end > 1440 ? `${addDaysYmd(x.date, 1)}T${hhmm(x.end - 1440)}:00` : `${x.date}T${hhmm(x.end)}:00`,
    break_minutes: x.brk ?? breakFor(x.end - x.start), hours: +(x.paidMin / 60).toFixed(2),
    notes: null, ai_generated: true, confirmed_by_staff: false, status: 'scheduled' as const,
  }))).map(s => {
    const d = open.find(o => o.date === s.start_time.slice(0, 10)), x = people.find(p => p.s.id === s.staff_member_id)?.placed.find(y => y.id === s.id && y.date === s.start_time.slice(0, 10))
    return d && x ? { ...s, why: shiftWords(d, x), why_for: whyKey(s) } : s
  }).sort((a, b) => a.start_time.localeCompare(b.start_time) || a.staff_name.localeCompare(b.staff_name))

  const warnings: string[] = []
  for (const h of holidays) {
    warnings.push(h.rostered
      ? `${dayLabel(h.date)} is ${h.name}. Public holiday rates apply, and staff can reasonably refuse to work it, so ask them first.`
      : `${dayLabel(h.date)} is ${h.name}. I left it empty because I don't know if you're opening.`)
  }
  const unknownHours = days.filter(d => d.status === 'unknown_hours')
  if (unknownHours.length) warnings.push(`No opening hours are saved for ${list(unknownHours.map(d => d.weekday))}, so I left ${unknownHours.length === 1 ? 'it' : 'them'} empty. Are you open? Set your hours, then generate again.`)
  if (unknownHolidayDays.length) warnings.push(`I can't confirm whether ${list(unknownHolidayDays.map(dayLabel))} ${unknownHolidayDays.length === 1 ? 'is a public holiday' : 'are public holidays'}. Check before you publish.`)
  for (const d of [...open].sort((a, b) => a.date.localeCompare(b.date))) {
    const mine = gaps.filter(g => g.date === d.date)
    if (!mine.length) continue
    const none = mine.filter(g => g.nobody), some = mine.filter(g => !g.nobody)
    const why = new Map<string, string[]>()
    for (const p of people) {
      if (p.placed.some(x => x.date === d.date)) continue
      const g = none[0] ?? mine[0]
      const from = Math.min(minutes(g.from), Math.max(d.open, d.close - MIN_SHIFT_MIN))
      const r = refusal(p, d.date, from, Math.min(d.close, from + MIN_SHIFT_MIN))
      if (r) why.set(REFUSAL_TEXT[r], [...(why.get(REFUSAL_TEXT[r]) ?? []), p.s.name.split(' ')[0]])
    }
    const because = [...why].map(([text, names]) => `${list(names)} ${text}`).join('; ')
    if (none.length) warnings.push(`${dayLabel(d.date)}: nobody can cover ${list(none.map(g => `${g.from}–${g.to}`))} within the work rules${because ? ` (${because})` : ''}.`)
    else if (some.length) warnings.push(`${dayLabel(d.date)}: short by ${Math.max(...some.map(g => g.short_by))} for ${list(some.map(g => `${g.from}–${g.to}`))}${because ? ` (${because})` : ''}.`)
  }
  for (const p of people) {
    const out = open.map(d => lapsedOn(p, d.date)).find(Boolean), first1 = out && open.find(d => lapsedOn(p, d.date))!.date
    if (out) warnings.push(`${p.s.name} was left off${first1 === open[0].date ? '' : ` from ${dayLabel(first1!)}`}: their ${out.name} ${out.expiry.slice(0, 10) < week[0] ? 'ran' : 'runs'} out on ${dayLabel(out.expiry.slice(0, 10))}. You can still put them on yourself. The roster will flag it.`)
    if (open.length && !inWeek(p).length && !(out && first1 === open[0].date)) {
      const reasons = open.map(d => refusal(p, d.date, d.open, Math.min(d.close, d.open + MIN_SHIFT_MIN)))
      const first = reasons[0]
      warnings.push(`${p.s.name} has no shifts: ${first && reasons.every(r => r === first) ? REFUSAL_TEXT[first] : 'everyone needed was already covered'}.`)
    }
    const h = paidMin(p) / 60
    const w = p.s.wants, c = contractOf(p)
    // Somebody left off for a certificate has been named above, with the reason: their hours are not a second thing gone wrong.
    if (c !== null && open.length && h < c - SLOT / 60 - 1e-9 && !out) warnings.push(`${p.s.name} is on ${+h.toFixed(2)} hours, less than the ${c} in their contract${leaveDays(p) ? ` after ${plural(leaveDays(p), 'day')} of leave` : ''}.${h < c - AGREED_SLACK_HOURS - 1e-9 ? ` ${whyShort(p)}` : ''}`)
    if (c !== null && h > c + AGREED_SLACK_HOURS + 1e-9) warnings.push(`${p.s.name} is on ${+h.toFixed(2)} hours, more than the ${c} they agreed. Shifts already on the week, or at another site, take them there.`)
    if (w?.max != null && h > w.max + 1e-9) warnings.push(`${p.s.name} is on ${+h.toFixed(2)} hours, more than the ${w.max} they want. Nobody else could cover it.`)
    else if (w?.min != null && h < w.min - 1e-9) warnings.push(`${p.s.name} is on ${+h.toFixed(2)} hours, less than the ${w.min} they want.`)
    else if (w?.max == null && c === null && p.s.employment_type !== 'full_time' && h > PART_TIME_TARGET_HOURS) warnings.push(`${p.s.name} is on ${+h.toFixed(2)} hours, more than the ${PART_TIME_TARGET_HOURS} I aim for with part-time and casual staff.`)
  }
  const shutJobs = (input.works ?? []).flatMap(w => { const shut = days.filter(d => d.status === 'closed' && w.days.includes(weekdayOf(d.date))); return shut.length ? [`${w.name} on ${list(shut.map(d => d.weekday))} was left out, because your opening hours say you're closed.`] : [] })
  warnings.push(...shutJobs)
  const roleMissing = new Set<string>()
  for (const d of open) d.roles.forEach((role, i) => {
    const at = d.open + i * SLOT
    if (role && !people.some(p => hasRole(p, role) && p.placed.some(x => x.date === d.date && x.start <= at && x.end > at))) roleMissing.add(`${dayLabel(d.date)} needs a ${role} and has no one with that role for all of it.`)
  })
  warnings.push(...roleMissing)
  for (const p of people) {
    const days = [...new Set(p.placed.filter(x => x.drafted && asksOff(p, x.date)).map(x => x.date))].sort()
    if (days.length) warnings.push(`${p.s.name} has asked for leave on ${list(days.map(dayLabel))} and is rostered then, because nobody else could do it. Answer the request first.`)
  }

  if (lim.labourTargetPct && !lim.avgHourCents) warnings.push(`Your ${lim.labourTargetPct}% wage target was not used: no pay rates are on file, so Aria cannot turn it into people per hour.`)
  const basis: ScheduleResult['basis'] = open.some(d => (sales.tradedDays[d.dow] ?? 0) >= MIN_SAMPLES) ? 'sales' : 'opening_hours'
  const total = +shifts.reduce((a, s) => a + s.hours, 0).toFixed(2)
  const used = new Set(shifts.map(s => s.staff_member_id)).size
  const thin = open.filter(d => (sales.tradedDays[d.dow] ?? 0) < MIN_SAMPLES)
  const closedDays = days.filter(d => d.status === 'closed'), pastDays = days.filter(d => d.status === 'past')
  const reasoning = [
    shifts.length
      ? `${plural(shifts.length, 'shift')} for ${plural(used, 'person', 'people')}, ${total} paid hours, at least ${minCover} on while you're open where the team allows.`
      : open.length ? 'No shifts could be placed for this week.'
        : unknownHours.length ? 'I need your opening hours before I can roster this week.' : 'There are no open days left to roster this week.',
    !open.length ? '' : basis === 'opening_hours'
      ? 'There are no recent sales to go on, so this is based on your opening hours only.'
      : `Busier hours have more people, based on your last 4 weeks of sales (one person for every $${Math.round(perPerson)} an hour).`
        + (perPersonFrom === 'target' ? ` That is your ${lim.labourTargetPct}% wage target at an average of $${((lim.avgHourCents ?? 0) / 100).toFixed(2)} an hour before weekend and evening rates.` : '')
        + (thin.length ? ` ${list(thin.map(d => DAY_NAMES[d.dow]))} ${thin.length === 1 ? 'has' : 'have'} too few recent sales, so ${thin.length === 1 ? 'it uses' : 'they use'} opening hours only.` : ''),
    shifts.length && input.priority && input.priority.kind !== 'balanced' ? { lowest_cost: 'You asked for the lowest wage cost, so whoever costs least on an ordinary weekday hour was put on first, within the work rules.', equal_hours: 'You asked for equal hours, so whoever had the fewest was put on first.', past_pattern: 'You asked for your usual pattern, so people who have worked that weekday in the last 8 weeks were put on first.' }[input.priority.kind] : '',
    closedDays.length ? `Nothing on ${list(closedDays.map(d => dayLabel(d.date)))}: your opening hours say you're closed.` : '',
    pastDays.length ? `${list(pastDays.map(d => dayLabel(d.date)))} ${pastDays.length === 1 ? 'has' : 'have'} already started or finished, so nothing new was added there.` : '',
    input.steady?.last && shifts.length ? (n => (n ? `${plural(n, 'shift')} kept from last week.` : 'None of last week’s shifts still fitted.'))(people.flatMap(p => p.placed).filter(x => x.from === 'last_week').length) : '',
    (input.noticed ?? []).length && shifts.length ? 'What Aria noticed you usually change was used.' : '',
    shifts.length ? (input.works ?? []).length ? `Hours were added for ${list([...new Set((input.works ?? []).map(w => w.name))])}.` : 'Shifts run from opening to closing. Add set-up or pack-down time if you need it.' : '',
  ].filter(Boolean).join(' ')

  return { shifts, days, gaps, openings, basis, holidays, reasoning, warnings, total_hours: total }
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}
