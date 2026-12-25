/**
 * FIX-MONEY-1 P8 — VERIFIED AWARD PAY. The one engine roster costing and payroll use to price an hour.
 *
 * WHY: P2 pointed roster + payroll at award-rates.ts, whose values were a hand-kept snapshot
 * (Sunday 1.50 retail / 1.75 hospitality, Level 1 $23.23, no casual column, a 1.15 "evening"). That
 * lowered Sunday pay to rates nobody had verified — a wage-law risk. This file carries the CURRENT
 * award tables, read from the Fair Work Ombudsman's award library on 2026-12-20, per employment
 * type, with source and as-at date on every award, and it prices every hour so that:
 *
 *   NEVER BELOW THE AWARD. Each hour is paid at max(the staff member's own rate scaled by the
 *   award's penalty, the award's lowest-classification minimum × that penalty). When something is
 *   not known — employment type, which award applies, the classification level, whether a day is a
 *   public holiday, a table cell nobody could read — the HIGHER candidate is paid and the hour is
 *   flagged. An unreadable cell is never priced below the old 2.0×.
 *
 * WHAT IT IS NOT: an award-compliance statement (M165 open). It does not know classification levels
 * (it floors at the lowest adult classification), allowances, junior rates, split-shift or minimum-
 * engagement rules, or span-of-hours agreements. Those stay the owner's responsibility and are said so.
 *
 * Percentages are "% of minimum hourly rate". Casual columns are as published — INCLUSIVE of the 25%
 * casual loading. A staff member's stored rate is treated as THEIR ordinary rate (inclusive of the
 * loading for a casual), so a penalty is applied to it relative to that ordinary column
 * (Sunday casual retail: 175/125 = 1.4× the stored casual rate) — and the absolute floor
 * (minimum × 175%) catches a casual whose stored rate was entered WITHOUT the loading.
 */
import { isAuPublicHoliday, type AuState } from '@/lib/au-public-holidays'
import type { WeekSoFar } from './week-hours'

export type VerifiedAwardKind = 'retail' | 'hospitality' | 'restaurant' | 'fast_food'
export type PayEmployment = 'ft_pt' | 'casual'
export type DayKind = 'weekday' | 'saturday' | 'sunday' | 'public_holiday'

/** null = the cell could not be read/verified → priced as unknown (flagged, never below 2.0×). */
type Pct = number | null

interface Column {
  ordinary: number
  saturday: Pct
  sunday: Pct
  public_holiday: Pct
  /** Weekday time bands: [fromHour, toHour) local, % (or null) and flat cents per hour. */
  weekday_bands: Array<{ from: number; to: number; pct: Pct; flat_cents: number }>
  /** Overtime % by day; first_hours = the "first N hours" tier. */
  overtime: { weekday_first: Pct; weekday_after: Pct; saturday_first: Pct; saturday_after: Pct; sunday: Pct; public_holiday: Pct; first_hours: number }
}

export interface VerifiedAward {
  code: string
  name: string
  source_url: string
  /** "incorporates all amendments up to and including" — as the page states it. */
  current_to: string
  read_on: string
  /** Lowest ADULT classification's minimum hourly rate, dollars, and which classification it is. */
  min_hourly: number
  min_classification: string
  ft_pt: Column
  casual: Column
  notes: string[]
  /**
   * TEAM-7 job 5 — the award's own words on where the first overtime rate ends, read on the day named. Present = the
   * engine splits overtime at exactly `first_hours` of overtime in the day. Absent = the clause could not be read, so the
   * older hour-by-hour working is left alone and every tiered overtime line says "unverified".
   */
  overtime_clause?: { url: string; read_on: string; page_current_to: string; wording: string[] }
  /**
   * TEAM-7 (bar 24) — when the WEEK makes overtime. Present = hours past 38 ordinary hours in the week are overtime, for every
   * employment type; `part_time_over_agreed` = a part-timer's overtime starts at the hours agreed with them. Absent = the clause
   * could not be read, so no weekly overtime is added and hours past 38 say "unverified".
   */
  weekly_clause?: { url: string; read_on: string; page_current_to: string; part_time_over_agreed: boolean; wording: string[] }
}

const READ_ON = '2026-12-20'
/**
 * TEAM-7 job 5 — OVERTIME TIERS, read 25 Dec 2026 from the Fair Work Commission's consolidated award pages
 * (awards.fairwork.gov.au). library.fairwork.gov.au, where the tables above were read, was offline that day ("some of our
 * services are offline"). ⚠ The pages reached were stored copies of OLDER consolidations than the tables above (see
 * `page_current_to` on each): the row labels and percentages on them match the tables above, and the wording about how
 * overtime is counted is quoted as it stood there. The Fast Food award page could not be reached at all (blocked), so its
 * tier boundary is NOT verified and is left as it was.
 *
 * THE FAULT THIS FIXED: the tier ("first N hours" or "after N hours") was chosen once per clock hour, at the start of that
 * hour, so the cheaper first rate could run for up to almost an hour past N. A 12.5-hour casual retail weekday paid 3.54
 * hours at 175% and 0.96 at 225%, where the table says 3 and 1.5. Overtime is now cut at exactly N hours of overtime.
 *
 * WEEKLY OVERTIME, read 26 Dec 2026 on the same pages (the clauses are on each award as `weekly_clause`). THE FAULT: overtime was
 * only ever "past 8 hours in one shift", so a full-timer on six 7.6-hour shifts had 45.6 ordinary hours and no overtime. Now the
 * ordinary hours of the week are counted, and those past 38 are overtime. An hour already overtime because of its day is not
 * counted towards the 38, so no hour is overtime twice.
 *   Averaging: each award lets a shop average 38 over a cycle of up to 4 weeks. Aria holds no shop's cycle, so it counts week by
 *   week, which never pays less, and the line says so.
 * STILL NOT WORKED OUT: the roster (a part-timer past their rostered finish in hospitality and restaurants), the span of hours,
 * and rostered days off. "Past 8 hours in one shift" is kept although the awards allow longer ordinary days (retail 9, or 11 once a
 * week, cl. 15.4 and 15.5; hospitality cl. 15.1 and restaurants cl. 15.1(b) 11.5; casuals 12): it pays more, never less.
 */
const OT_READ_ON = '2026-12-25', WEEK_READ_ON = '2026-12-26'
/** Ordinary hours in a week for a full-time employee in every award here. */
export const ORDINARY_WEEK_HOURS = 38

export const VERIFIED_AWARDS: Readonly<Record<VerifiedAwardKind, VerifiedAward>> = {
  retail: {
    code: 'MA000004', name: 'General Retail Industry Award 2020',
    source_url: 'https://library.fairwork.gov.au/award/?krn=MA000004',
    current_to: '2026-12-01 (PR813655)', read_on: READ_ON,
    min_hourly: 27.81, min_classification: 'Retail Employee Level 1 (cl. 17.1 Table 4)',
    ft_pt: {
      ordinary: 1.0, saturday: 1.25, sunday: 1.5, public_holiday: 2.25,
      weekday_bands: [{ from: 18, to: 24, pct: 1.25, flat_cents: 0 }],
      overtime: { weekday_first: 1.5, weekday_after: 2.0, saturday_first: 1.5, saturday_after: 2.0, sunday: 2.0, public_holiday: 2.5, first_hours: 3 },
    },
    casual: {
      ordinary: 1.25, saturday: 1.5, sunday: 1.75, public_holiday: 2.5,
      weekday_bands: [{ from: 18, to: 24, pct: 1.5, flat_cents: 0 }],
      overtime: { weekday_first: 1.75, weekday_after: 2.25, saturday_first: 1.75, saturday_after: 2.25, sunday: 2.25, public_holiday: 2.75, first_hours: 3 },
    },
    notes: ['Penalty rates cl. 22.1 Table 12; overtime cl. 21.2(c) Table 11 ("Monday to Saturday—first 3 hours").'],
    overtime_clause: {
      url: 'https://awards.fairwork.gov.au/MA000004.html', read_on: OT_READ_ON, page_current_to: '10 December 2025 (PR794061)',
      wording: ['21.2(b) "Overtime is calculated on a daily basis."', 'Table 11—Overtime rates: "Monday to Saturday—first 3 hours" 150% / 175% casual; "Monday to Saturday—after 3 hours" 200% / 225%; "Sunday" 200% / 225%; "Public holiday" 250% / 275%.', 'Note 2: "The overtime rates for casual employees have been calculated by adding the casual loading prescribed by clause 11.1".'],
    },
    weekly_clause: {
      url: 'https://awards.fairwork.gov.au/MA000004.html', read_on: WEEK_READ_ON, page_current_to: '10 December 2025 (PR794061)', part_time_over_agreed: true,
      wording: ['cl. 15.6(g): full-time hours average 38 a week: 38 in 1 week, 76 in 2, 114 in 3 or 152 in 4, or a longer cycle by agreement.', 'cl. 21.2 Table 10, full-time: hours past the ordinary hours of work.', 'cl. 10.8 and Table 10, part-time: hours past the guaranteed hours agreed under 10.5, or varied in writing under 10.6 before the shift ends (never to 38 or more).', 'cl. 21.2 Table 10, casual: hours past 38 a week, or past 38 averaged over the roster cycle.'],
    },
  },
  hospitality: {
    code: 'MA000009', name: 'Hospitality Industry (General) Award 2020',
    source_url: 'https://library.fairwork.gov.au/award/?krn=MA000009',
    current_to: '2026-07-01 (PR799280, PR799290, PR799447)', read_on: READ_ON,
    min_hourly: 25.74, min_classification: 'Introductory level (cl. 18.1 Table 3)',
    ft_pt: {
      ordinary: 1.0, saturday: 1.25, sunday: 1.5, public_holiday: 2.25,
      weekday_bands: [{ from: 19, to: 24, pct: 1.0, flat_cents: 295 }, { from: 0, to: 7, pct: 1.0, flat_cents: 442 }],
      // cl. 28.4 Table 13 — Mon–Fri first 2h 150%, after 2h 200%, midnight Fri–midnight Sun 200%.
      // A public-holiday overtime rate was not in the text read → unknown.
      overtime: { weekday_first: 1.5, weekday_after: 2.0, saturday_first: 2.0, saturday_after: 2.0, sunday: 2.0, public_holiday: null, first_hours: 2 },
    },
    casual: {
      ordinary: 1.25, saturday: 1.5, sunday: 1.75, public_holiday: 2.5,
      weekday_bands: [{ from: 19, to: 24, pct: 1.25, flat_cents: 295 }, { from: 0, to: 7, pct: 1.25, flat_cents: 442 }],
      // Schedule B.2.4 was read only through a summary that did not state its base → unknown.
      overtime: { weekday_first: null, weekday_after: null, saturday_first: null, saturday_after: null, sunday: null, public_holiday: null, first_hours: 2 },
    },
    notes: ['Penalty rates cl. 29.2 Table 14 (casual column "inclusive of casual loading"); evening/early-morning loadings are flat $ per hour or part hour.'],
    overtime_clause: {
      url: 'https://awards.fairwork.gov.au/MA000009.html', read_on: OT_READ_ON, page_current_to: '27 August 2024 (PR777236 and PR777967)',
      wording: ['28.3 "In calculating overtime payments, overtime worked on any day stands alone from overtime worked on any other day."', 'Table 13—Overtime rates: "Monday to Friday—first 2 hours" 150%; "Monday to Friday—after 2 hours" 200%; "Midnight Friday to midnight Sunday" 200%; "Rostered day off" 200%.'],
    },
    weekly_clause: {
      url: 'https://awards.fairwork.gov.au/MA000009.html', read_on: WEEK_READ_ON, page_current_to: '27 August 2024 (PR777236 and PR777967)', part_time_over_agreed: false,
      wording: ['cl. 9 and 15.1: full-time is an average of 38 ordinary hours a week, over up to 4 weeks (152 hours).', 'cl. 28.2(a), full-time: any time past their ordinary hours.', 'cl. 10.13(b), part-time: past 38 a week (or the roster cycle average), past the daily limits, or past the rostered hours.', 'cl. 11.2 and 11.4, casual: past 38 a week (or averaged over a cycle of up to 4 weeks) or 12 hours a day.'],
    },
  },
  restaurant: {
    code: 'MA000119', name: 'Restaurant Industry Award 2020',
    source_url: 'https://library.fairwork.gov.au/award/?krn=MA000119',
    current_to: '2026-07-01', read_on: READ_ON,
    min_hourly: 25.74, min_classification: 'Introductory Level (cl. 18 Table 3)',
    ft_pt: {
      ordinary: 1.0, saturday: 1.25, sunday: 1.5, public_holiday: 2.25,
      weekday_bands: [{ from: 22, to: 24, pct: 1.0, flat_cents: 295 }, { from: 0, to: 6, pct: 1.0, flat_cents: 442 }],
      overtime: { weekday_first: 1.5, weekday_after: 2.0, saturday_first: 1.75, saturday_after: 2.0, sunday: 2.0, public_holiday: null, first_hours: 2 },
    },
    // Casual Sunday is 150% (Introductory–Level 2) or 175% (Level 3–6). Level is not recorded → the higher.
    casual: {
      ordinary: 1.25, saturday: 1.5, sunday: 1.75, public_holiday: 2.5,
      weekday_bands: [{ from: 22, to: 24, pct: 1.25, flat_cents: 295 }, { from: 0, to: 6, pct: 1.25, flat_cents: 442 }],
      // Table 7 has one column with no casual split stated in the text read → unknown for casuals.
      overtime: { weekday_first: null, weekday_after: null, saturday_first: null, saturday_after: null, sunday: null, public_holiday: null, first_hours: 2 },
    },
    notes: ['Penalty rates cl. 24.2 Table 8; overtime cl. 23.4 Table 7. Casual Sunday uses the Level 3–6 column (175%) because level is not recorded.'],
    overtime_clause: {
      url: 'https://awards.fairwork.gov.au/MA000119.html', read_on: OT_READ_ON, page_current_to: '27 August 2024 (PR777355 and PR778103)',
      wording: ['23.3 "In calculating overtime payments, overtime worked on any day stands alone from overtime worked on any other day."', 'Table 7: "Monday to Friday—first 2 hours" 150; "Monday to Friday—after 2 hours" 200; "Saturday—first 2 hours" 175; "Saturday—after 2 hours" 200; "Sunday—all time worked" 200.'],
    },
    weekly_clause: {
      url: 'https://awards.fairwork.gov.au/MA000119.html', read_on: WEEK_READ_ON, page_current_to: '27 August 2024 (PR777355 and PR778103)', part_time_over_agreed: false,
      wording: ['cl. 9: full-time is an average of 38 ordinary hours a week over no more than 4 weeks.', 'cl. 23.1(a), full-time: outside the spread or the rostered hours.', 'cl. 10.13(b), part-time: past 38 a week (or the roster cycle average), past the daily maximum, or past the rostered hours.', 'cl. 11.2 and 11.5, casual: past 38 a week (or averaged over a cycle of up to 4 weeks) or 12 hours a day.'],
    },
  },
  fast_food: {
    code: 'MA000003', name: 'Fast Food Industry Award 2010',
    source_url: 'https://library.fairwork.gov.au/award/?krn=MA000003',
    current_to: '2026-12-01 (PR813654)', read_on: READ_ON,
    min_hourly: 27.81, min_classification: 'Fast Food Employee Level 1 (Table 3)',
    // Sunday is 125/150 for Level 1 and 150/175 for Levels 2–3. Level is not recorded → the higher.
    ft_pt: {
      ordinary: 1.0, saturday: 1.25, sunday: 1.5, public_holiday: 2.25,
      weekday_bands: [{ from: 22, to: 24, pct: 1.1, flat_cents: 0 }, { from: 0, to: 6, pct: 1.15, flat_cents: 0 }],
      overtime: { weekday_first: 1.5, weekday_after: 2.0, saturday_first: 1.5, saturday_after: 2.0, sunday: 2.0, public_holiday: 2.5, first_hours: 2 },
    },
    casual: {
      ordinary: 1.25, saturday: 1.5, sunday: 1.75, public_holiday: 2.5,
      weekday_bands: [{ from: 22, to: 24, pct: 1.35, flat_cents: 0 }, { from: 0, to: 6, pct: 1.4, flat_cents: 0 }],
      overtime: { weekday_first: 1.75, weekday_after: 2.25, saturday_first: 1.75, saturday_after: 2.25, sunday: 2.25, public_holiday: 2.75, first_hours: 2 },
    },
    // No weekly_clause: on 26 Dec 2026 the current page was blocked. An out-of-date copy (July 2022, fwc.gov.au) had overtime past 38 a
    // week and past a part-timer's agreed hours, but it is not the award in force, so nothing is built on it.
    notes: ['Penalty rates cl. 21 (casual "calculated by adding the casual loading"); overtime cl. 20.6.'],
  },
}

/** The floor an unreadable cell is priced at, as a multiple of the stored ordinary rate (the old payroll Sunday). */
export const UNKNOWN_CELL_FLOOR_MULTIPLIER = 2.0

export type PayFlag =
  | 'employment_type_unknown'
  | 'award_not_confirmed'
  | 'holiday_unknown'
  | 'cell_unknown'
  | 'award_floor_applied'
  | 'rate_unknown'
  // TEAM-3 — extra the award adds that is not a rate: paid up to the minimum shift, and the loading for a meal break not given.
  | 'min_engagement_topup'
  | 'missed_meal_extra'

export const PAY_FLAG_TEXT: Record<PayFlag, string> = {
  employment_type_unknown: 'employment type not recorded — check (paid at the higher of the full/part-time and casual rates)',
  award_not_confirmed: 'award not confirmed for this business type — check (paid at the highest candidate award)',
  holiday_unknown: 'public-holiday status unknown for this date — check (paid at the public-holiday rate)',
  cell_unknown: 'an award rate could not be verified — check (paid at no less than 2× the ordinary rate)',
  award_floor_applied: 'the stored rate was below the award minimum for this time — raised to the award minimum',
  rate_unknown: 'no pay rate on file — priced at the award minimum',
  min_engagement_topup: 'shorter than the award’s minimum shift — paid for the minimum',
  missed_meal_extra: 'no meal break was recorded — the award’s extra for a missed break is added',
}

/** Which award(s) may cover a business, from businesses.industry. More than one = not confirmed. */
export function awardCandidatesFor(industry: string | null | undefined): VerifiedAwardKind[] {
  const i = String(industry ?? '').toLowerCase()
  if (!i.trim()) return ['retail', 'hospitality', 'restaurant', 'fast_food']
  if (/restaurant|dining|bistro/.test(i)) return ['restaurant']
  if (/caf[eé]|coffee/.test(i)) return ['restaurant', 'hospitality']
  if (/takeaway|take-away|fast ?food|quick service/.test(i)) return ['fast_food']
  if (/bakery/.test(i)) return ['retail', 'fast_food']
  if (/bar|pub|hotel|hospitality|catering|club|tavern/.test(i)) return ['hospitality']
  if (/liquor|bottle|retail|shop|store|grocer|convenience/.test(i)) return ['retail']
  return ['retail', 'hospitality', 'restaurant', 'fast_food']
}

/** staff_members.employment_type → the award column(s). Anything not full/part-time/casual is unknown. */
export function employmentColumns(employmentType: string | null | undefined): { cols: PayEmployment[]; known: boolean } {
  const t = String(employmentType ?? '').toLowerCase()
  if (t === 'full_time' || t === 'part_time') return { cols: ['ft_pt'], known: true }
  if (t === 'casual') return { cols: ['casual'], known: true }
  return { cols: ['ft_pt', 'casual'], known: false }
}

/** One formatter a zone. Making one is the slow part, and this was making one for every sale, clock-in and shift it read. */
const CLOCKS = new Map<string, Intl.DateTimeFormat>()
const clockFor = (timeZone: string) => {
  let f = CLOCKS.get(timeZone)
  if (!f) CLOCKS.set(timeZone, f = new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }))
  return f
}

/** Local wall-clock 'YYYY-MM-DDTHH:MM' of an instant in a zone, or of a naive local string as-is. */
export function localWallClock(iso: string, timezone?: string | null): string {
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(iso)
  if (!hasZone || !timezone) return iso.slice(0, 16)
  const parts = Object.fromEntries(clockFor(timezone).formatToParts(new Date(iso)).map(p => [p.type, p.value]))
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}`
}

const toMin = (wall: string) => Date.parse(wall.slice(0, 16) + ':00Z') / 60000
const fromMin = (m: number) => new Date(m * 60000).toISOString().slice(0, 16)

function dayKindOf(date: string, state: AuState): { kind: DayKind; holidayUnknown: boolean } {
  const ph = isAuPublicHoliday(date, state)
  if (ph === true) return { kind: 'public_holiday', holidayUnknown: false }
  // Unknown holiday status → price the higher candidate (the public-holiday rate) and flag.
  if (ph === null) return { kind: 'public_holiday', holidayUnknown: true }
  const dow = new Date(date + 'T12:00:00Z').getUTCDay()
  return { kind: dow === 0 ? 'sunday' : dow === 6 ? 'saturday' : 'weekday', holidayUnknown: false }
}

export interface ShiftPayInput {
  /** Local wall-clock (naive) or zoned ISO; zoned is converted with `timezone`. */
  start: string
  end: string
  /** Paid hours. Defaults to elapsed − breakMinutes. */
  paidHours?: number
  breakMinutes?: number
  /** The staff member's own ordinary hourly rate, cents (loaded for a casual). null/0 = unknown. */
  rateCents: number | null
  employmentType: string | null | undefined
  awards: VerifiedAwardKind[]
  state: AuState
  timezone?: string | null
  /**
   * TEAM-3 — this person's lowest ordinary hourly rate under each candidate award, dollars (their classification level, and a
   * junior percentage only when award-rules.ts could prove it). Missing = the award's lowest adult classification, as before.
   */
  floor?: Partial<Record<VerifiedAwardKind, number>>
  /** The award's minimum shift for this person, hours. A shorter shift is paid up to it, at the rate of its last hour. */
  minEngagementHours?: number | null
  /** No meal break was given: `pct` of the ordinary hourly rate is added for each hour worked past `afterHours`. */
  missedMeal?: { pct: number; afterHours: number } | null
  /**
   * TEAM-7 — the sentence that says this person's award minimum is a junior rate (award-rules.ts personFloor writes one,
   * beginning "Junior rate:"). Only words: the junior percentage itself is already inside `floor`. Given → every pay line
   * says so. Not given → no line claims a junior rate.
   */
  juniorWords?: string | null
  /** TEAM-7 (bar 24) — what they had already worked this week (week-hours.ts). Not given = only the shift itself is looked at, as before. */
  week?: WeekSoFar | null
}

export interface ShiftPay {
  cents: number
  /** paid hours × stored rate — what the hours cost with no penalty/overtime at all. */
  base_cents: number
  paid_hours: number
  flags: PayFlag[]
  unknown_dates: string[]
  /** Day kind of the shift's start date (for display). */
  start_day: DayKind
  /** TEAM-3 — hours added to reach the award's minimum shift, and cents added for a meal break not given. Both are inside `cents`. */
  topup_hours?: number
  missed_meal_cents?: number
  /**
   * TEAM-7 (bar 24) — the same `cents`, split by type of pay. The lines add up to `cents` to the cent, always: they are the
   * working of that one figure, not a second calculation. Empty when nothing was paid.
   */
  lines: PayLine[]
}

export type PayLineType =
  | 'ordinary' | 'evening' | 'early_morning' | 'saturday' | 'sunday' | 'public_holiday' | 'overtime'
  /** Time paid but not worked, to reach the award's shortest shift. */
  | 'minimum_shift'
  /** The award's extra for a meal break that was not given. Its `hours` are the hours the extra is paid on, not extra hours of work. */
  | 'missed_meal'

export const PAY_LINE_LABEL: Record<PayLineType, string> = {
  ordinary: 'Ordinary hours', evening: 'Evening', early_morning: 'Early morning', saturday: 'Saturday', sunday: 'Sunday',
  public_holiday: 'Public holiday', overtime: 'Overtime', minimum_shift: 'Minimum shift top-up', missed_meal: 'Missed meal break',
}

export interface PayLine {
  type: PayLineType
  /** The kind of day the hours fell on (an overtime line says which day's overtime it is). */
  day: DayKind
  /** Hours on this line, to 4 places. Every line except `missed_meal` adds up to the paid hours plus any minimum-shift top-up. */
  hours: number
  /** Cents an hour actually paid on this line. Not rounded to a whole cent: a casual Sunday on $31.50 is 4410 exactly, others are not. */
  rate_cents: number
  /**
   * What the award gives this time, as a multiple of its minimum hourly rate (1.75 = 175%). null = UNKNOWN: the award's rate
   * for this time could not be verified, so the line was paid at no less than 2 times the ordinary rate and must be checked.
   */
  multiplier: number | null
  /** Dollars an hour the award adds on top of the percentage (hospitality and restaurant evenings), in cents. 0 when there is none. */
  flat_cents: number
  cents: number
  /** Why this rate, in plain words. */
  reason: string
  award: VerifiedAwardKind
  /** The award column paid: 'casual' rates include the 25% casual loading. */
  employment: PayEmployment
  /**
   * Casual only: the part of `cents` that is the 25% casual loading. null = not a casual line, or UNKNOWN (an overtime
   * line or an unverified rate: the award text read does not say how the loading sits inside those rates, so it is not guessed).
   */
  casual_loading_cents: number | null
  /** True when the award minimum used for this person is a junior rate (the caller said so in `juniorWords`). */
  junior: boolean
  /** True when the rate on file was under the award minimum for this time and the award minimum was paid. */
  raised_to_award_minimum: boolean
  /**
   * Overtime lines only. 'verified' = the hours are cut where the award's overtime clause says the first rate ends (the
   * clause is quoted in VERIFIED_AWARDS[award].overtime_clause). 'unverified' = that clause could not be read, so the cut is
   * the older hour-by-hour one and must be checked. Left off every other line, and off overtime on a day with one overtime rate (Sunday, public holiday).
   */
  overtime_tier?: 'verified' | 'unverified'
}

/** One stretch of a shift at one rate, before rounding: what priceOne adds to its total, with why. */
interface Seg {
  type: PayLineType; day: DayKind; hours: number; rate: number; multiplier: number | null; flat: number
  raised: boolean; noRate: boolean; holidayUnknown: boolean; date: string
  /** Weekday band the hours fell in, for the words. */
  band?: { from: number; to: number }
  /** Overtime only: which tier, whether the time's own rate was higher than the overtime rate, and whether where the first tier ends was read from the award. */
  ot?: { /** 'week' = overtime because of the week's hours, not the length of the shift. */ cause: 'day' | 'week'; limit: WeekLimit | null; first: boolean; firstHours: number; ownRateHigher: boolean; /** null = this day has one overtime rate, so there is no tier to cut. */ tierVerified: boolean | null }
  /** Past 38 hours in the week under an award whose weekly clause could not be read: paid as ordinary time, and said. */
  weekUnverified?: boolean
}

interface WeekLimit { hours: number; agreed: boolean }
/** The week's ordinary hours for this person under this award; null = no week was given, or the award's clause could not be read. */
function weekLimit(award: VerifiedAward, week: WeekSoFar | null | undefined): WeekLimit | null {
  if (!week || !award.weekly_clause) return null
  const agreed = award.weekly_clause.part_time_over_agreed && week.part_time && week.agreed != null && week.agreed < ORDINARY_WEEK_HOURS ? week.agreed : null
  return { hours: agreed ?? ORDINARY_WEEK_HOURS, agreed: agreed != null }
}

/** Price one (award, column) combination of a shift. `segs`, when given, receives the working behind the total. */
function priceOne(slices: Array<{ date: string; hour: number; hours: number; topup?: boolean }>, award: VerifiedAward, col: PayEmployment,
  rateCents: number | null, state: AuState, flags: Set<PayFlag>, unknownDates: Set<string>, floorHourly?: number, segs?: Seg[], week?: WeekSoFar | null): number {
  const c = award[col]
  const minCents = (floorHourly != null && floorHourly > 0 ? floorHourly : award.min_hourly) * 100
  // Relative scaling of the stored rate: stored rate is this person's ORDINARY rate for this column.
  const rel = (pct: number) => (rateCents != null ? rateCents * (pct / c.ordinary) : 0)
  // TEAM-7 — `raised` is remembered beside the figure so a pay line can say it. The figure itself is worked out exactly as before.
  let lastRaised = false
  const hourCents = (pct: Pct, flat: number): number => {
    lastRaised = false
    if (pct == null) {
      flags.add('cell_unknown')
      const stored = rateCents != null ? rateCents * UNKNOWN_CELL_FLOOR_MULTIPLIER : 0
      return Math.max(stored, minCents * c.ordinary * UNKNOWN_CELL_FLOOR_MULTIPLIER) + flat
    }
    const relative = rel(pct) + flat
    const floor = minCents * pct + flat
    if (rateCents != null && relative + 1e-9 < floor) { flags.add('award_floor_applied'); lastRaised = true }
    return Math.max(relative, floor)
  }
  let worked = 0
  let total = 0
  // TEAM-7 (bar 24) — the week: ordinary hours used so far, and overtime already worked today (each day's overtime starts its own first tier).
  const limit = weekLimit(award, week), weekCap = limit ? limit.hours : Infinity
  let ordinary = 0, otSoFar = 0, endedInOt = false
  for (const b of week?.before ?? []) {
    const ord = Math.min(b.hours, 8, Math.max(0, weekCap - ordinary))
    ordinary += ord
    if (award.overtime_clause && b.day === slices[0]?.date) otSoFar += b.hours - ord
  }
  for (const s of slices) {
    const { kind, holidayUnknown } = dayKindOf(s.date, state)
    if (holidayUnknown) { flags.add('holiday_unknown'); unknownDates.add(s.date) }
    // Penalty for the time itself.
    let pct: Pct; let flat = 0
    let bandOf: { from: number; to: number } | undefined
    if (kind === 'weekday') {
      const band = c.weekday_bands.find(b => s.hour >= b.from && s.hour < b.to)
      pct = band ? band.pct : c.ordinary
      flat = band ? band.flat_cents : 0
      bandOf = band ? { from: band.from, to: band.to } : undefined
    } else pct = c[kind]
    const penalty = hourCents(pct, flat)
    const penaltyRaised = lastRaised
    // Overtime: worked hours past 8 in this shift, or past the week's ordinary hours. Never paid below the time's own penalty.
    // One figure for both, so an hour that is past both is overtime once.
    const ordHours = Math.max(0, Math.min(s.hours, 8 - worked, (s.topup && !endedInOt ? Infinity : weekCap) - ordinary))   // time not worked does not itself pass the week's hours
    const otHours = s.hours - ordHours
    // TEAM-7 job 5 — overtime in this hour, cut at exactly `first_hours` of overtime where the award's clause was read
    // (overtime_clause). Where it was not, the tier is chosen once for the whole hour, as it always was, and the line says so.
    const otParts: Array<{ hours: number; rate: number } & Pick<Seg, 'multiplier' | 'flat' | 'raised' | 'ot'>> = []
    if (otHours > 1e-9) {
      const into = otSoFar // OT hours already worked today before this slice
      const o = c.overtime
      const tiered = kind === 'saturday' || kind === 'weekday', exact = !!award.overtime_clause
      const firstHours = !tiered ? 0 : exact ? Math.max(0, Math.min(otHours, o.first_hours - into)) : into < o.first_hours ? otHours : 0
      // The part of it before the shift itself reached 8 hours is overtime because of the week.
      const weekHours = Math.max(0, Math.min(otHours, 8 - worked - ordHours))
      const cuts = [0, ...[firstHours, weekHours].filter(x => x > 1e-9 && x < otHours - 1e-9).sort((x, y) => x - y), otHours]
      for (let i = 1; i < cuts.length; i++) {
        const part = { first: cuts[i] <= firstHours + 1e-9, week: cuts[i] <= weekHours + 1e-9, hours: cuts[i] - cuts[i - 1] }
        if (!(part.hours > 1e-9)) continue
        const otPct: Pct = kind === 'public_holiday' ? o.public_holiday
          : kind === 'sunday' ? o.sunday
          : kind === 'saturday' ? (part.first ? o.saturday_first : o.saturday_after)
          : (part.first ? o.weekday_first : o.weekday_after)
        const own = hourCents(otPct, 0), ownRaised = lastRaised
        const ownRateHigher = penalty > own
        otParts.push({ hours: part.hours, rate: Math.max(penalty, own), multiplier: ownRateHigher ? pct : otPct, flat: ownRateHigher ? flat : 0, raised: ownRateHigher ? penaltyRaised : ownRaised, ot: { cause: part.week ? 'week' : 'day', limit, first: tiered && part.first, firstHours: tiered ? o.first_hours : 0, ownRateHigher, tierVerified: tiered ? exact : null } })
      }
    }
    total += ordHours * penalty + otParts.reduce((t, x) => t + x.hours * x.rate, 0)
    if (segs) {
      const common = { day: kind, noRate: rateCents == null, holidayUnknown, date: s.date }
      const timeType: PayLineType = s.topup ? 'minimum_shift' : kind !== 'weekday' ? kind : !bandOf ? 'ordinary' : bandOf.from >= 12 ? 'evening' : 'early_morning'
      // An award whose weekly clause could not be read: the pay is unchanged, and the hours past 38 are their own line that says so.
      const past = week && !award.weekly_clause && !s.topup ? Math.max(0, Math.min(ordHours, ordinary + ordHours - ORDINARY_WEEK_HOURS)) : 0
      if (ordHours - past > 1e-9) segs.push({ ...common, type: timeType, hours: ordHours - past, rate: penalty, multiplier: pct, flat, raised: penaltyRaised, band: bandOf })
      if (past > 1e-9) segs.push({ ...common, type: timeType, hours: past, rate: penalty, multiplier: pct, flat, raised: penaltyRaised, band: bandOf, weekUnverified: true })
      for (const x of otParts) segs.push({ ...common, type: s.topup ? 'minimum_shift' : 'overtime', ...x, band: x.ot?.ownRateHigher ? bandOf : undefined })
    }
    worked += s.hours
    ordinary += ordHours
    otSoFar += otHours
    endedInOt = otHours > 1e-9
  }
  return total
}

export function priceShiftPay(input: ShiftPayInput): ShiftPay {
  const startWall = localWallClock(input.start, input.timezone)
  const endWall = localWallClock(input.end, input.timezone)
  const a = toMin(startWall), b = toMin(endWall)
  const elapsedH = Math.max(0, (b - a) / 60)
  const paid = input.paidHours != null ? Math.max(0, input.paidHours) : Math.max(0, elapsedH - (Number(input.breakMinutes) || 0) / 60)
  const scale = elapsedH > 0 ? paid / elapsedH : 0
  // Hour slices in local wall-clock time, each scaled so they sum to the paid hours.
  const slices: Array<{ date: string; hour: number; hours: number; topup?: boolean }> = []
  for (let m = a; m < b;) {
    const next = Math.min(b, Math.floor(m / 60) * 60 + 60)
    const wall = fromMin(m)
    slices.push({ date: wall.slice(0, 10), hour: Number(wall.slice(11, 13)), hours: ((next - m) / 60) * scale })
    m = next
  }
  const rate = input.rateCents != null && Number.isFinite(input.rateCents) && input.rateCents > 0 ? input.rateCents : null
  const flags = new Set<PayFlag>()
  // TEAM-3 — a shift shorter than the award's minimum is paid up to it: the missing time is priced as more of its last hour.
  const topup = input.minEngagementHours != null && paid > 0 && input.minEngagementHours > paid + 1e-9 ? input.minEngagementHours - paid : 0
  if (topup > 0 && slices.length) { const last = slices[slices.length - 1]; slices.push({ date: last.date, hour: last.hour, hours: topup, topup: true }); flags.add('min_engagement_topup') }
  const unknownDates = new Set<string>()
  if (rate == null) flags.add('rate_unknown')
  const emp = employmentColumns(input.employmentType)
  if (!emp.known) flags.add('employment_type_unknown')
  const awards = input.awards.length ? input.awards : (['retail', 'hospitality', 'restaurant', 'fast_food'] as VerifiedAwardKind[])
  if (awards.length > 1) flags.add('award_not_confirmed')
  // Every candidate (award × column) is priced; the HIGHEST is paid, and only the flags that the
  // paid candidate actually raised are reported beside the global ones.
  let best = -1
  let bestFlags = new Set<PayFlag>()
  let bestSegs: Seg[] = [], bestAward: VerifiedAwardKind = awards[0], bestCol: PayEmployment = emp.cols[0]
  for (const k of awards) for (const col of emp.cols) {
    const f = new Set<PayFlag>()
    const segs: Seg[] = []
    const v = priceOne(slices, VERIFIED_AWARDS[k], col, rate, input.state, f, unknownDates, input.floor?.[k], segs, input.week)
    if (v > best) { best = v; bestFlags = f; bestSegs = segs; bestAward = k; bestCol = col }
  }
  for (const f of bestFlags) flags.add(f)
  best = Math.max(0, best)
  // TEAM-3 — a meal break not given: the award's extra on the ORDINARY hourly rate (the stored rate, never under the award's own).
  let missed = 0
  let missedLine: { hours: number; rate: number; pct: number; afterHours: number } | null = null
  if (input.missedMeal && input.missedMeal.pct > 0 && paid > input.missedMeal.afterHours + 1e-9) {
    const ordinary = Math.max(rate ?? 0, ...awards.flatMap(k => emp.cols.map(col => (input.floor?.[k] ?? VERIFIED_AWARDS[k].min_hourly) * 100 * VERIFIED_AWARDS[k][col].ordinary)))
    missed = Math.round(ordinary * input.missedMeal.pct * (paid - input.missedMeal.afterHours))
    best += missed; flags.add('missed_meal_extra')
    missedLine = { hours: paid - input.missedMeal.afterHours, rate: ordinary * input.missedMeal.pct, pct: input.missedMeal.pct, afterHours: input.missedMeal.afterHours }
  }
  const startDay = dayKindOf(startWall.slice(0, 10), input.state)
  return {
    cents: Math.round(best),
    base_cents: Math.round(paid * (rate ?? 0)),
    paid_hours: +paid.toFixed(2),
    flags: [...flags],
    unknown_dates: [...unknownDates].sort(),
    start_day: startDay.kind,
    ...(topup > 0 ? { topup_hours: +topup.toFixed(2) } : {}),
    ...(missed > 0 ? { missed_meal_cents: missed } : {}),
    lines: payLines(bestSegs, Math.round(best), missed > 0 ? missedLine : null, missed, {
      award: bestAward, col: bestCol, awardsInDoubt: awards.length > 1, employmentKnown: emp.known, juniorWords: input.juniorWords ?? null, minEngagementHours: input.minEngagementHours ?? null,
    }),
  }
}

const hourWords = (h: number) => (h === 0 || h === 24 ? 'midnight' : h === 12 ? 'midday' : h < 12 ? `${h} am` : `${h - 12} pm`)
const pctWords = (m: number) => `${+(m * 100).toFixed(2)}%`
const dayWords: Record<DayKind, string> = { weekday: 'a weekday', saturday: 'a Saturday', sunday: 'a Sunday', public_holiday: 'a public holiday' }

/**
 * TEAM-7 (bar 24) — the winning candidate's working, grouped into pay lines and rounded so the lines add up to `totalCents`
 * exactly. Whole cents are given to each line rounded down, and the cents left over go one each to the lines that lost the
 * most by rounding down. No line is ever more than a cent away from its own hours times rate.
 */
function payLines(segs: Seg[], totalCents: number, missedLine: { hours: number; rate: number; pct: number; afterHours: number } | null, missedCents: number,
  ctx: { award: VerifiedAwardKind; col: PayEmployment; awardsInDoubt: boolean; employmentKnown: boolean; juniorWords: string | null; minEngagementHours: number | null }): PayLine[] {
  const award = VERIFIED_AWARDS[ctx.award], c = award[ctx.col], casual = ctx.col === 'casual'
  const groups = new Map<string, Seg & { exact: number; dates: Set<string> }>()
  for (const s of segs) {
    if (!(s.hours > 0)) continue
    const key = [s.type, s.day, s.rate.toFixed(6), s.multiplier ?? 'unknown', s.flat, s.raised, s.holidayUnknown, s.band ? `${s.band.from}-${s.band.to}` : '', s.ot ? `${s.ot.cause}${s.ot.first}${s.ot.ownRateHigher}${s.ot.tierVerified}` : '', s.weekUnverified ? 'week?' : ''].join('|')
    const g = groups.get(key)
    if (g) { g.hours += s.hours; g.exact += s.hours * s.rate; g.dates.add(s.date) }
    else groups.set(key, { ...s, exact: s.hours * s.rate, dates: new Set([s.date]) })
  }
  const rows = [...groups.values()]
  // Round down, then hand out what is left, largest loss first, so the lines add up to the shift total to the cent.
  const hoursTotal = totalCents - missedCents
  const cents = rows.map(r => Math.floor(r.exact + 1e-9))
  let left = hoursTotal - cents.reduce((a, b) => a + b, 0)
  const order = rows.map((r, i) => ({ i, lost: r.exact - cents[i] })).sort((a, b) => b.lost - a.lost || a.i - b.i)
  for (let n = 0; left > 0 && order.length; n++, left--) cents[order[n % order.length].i]++
  for (let n = 0; left < 0 && order.length; n++, left++) cents[order[order.length - 1 - (n % order.length)].i]--

  const awardWords = `${award.name}${ctx.awardsInDoubt ? ', the highest of the awards that may cover this business: check which one applies' : ''}`
  const lines: PayLine[] = rows.map((r, i) => {
    const known = r.multiplier != null
    const what = r.type === 'ordinary' ? 'Ordinary weekday hours'
      : r.type === 'evening' || r.type === 'early_morning' ? `Weekday ${r.type === 'evening' ? 'evening' : 'early morning'} hours${r.band ? ` (${hourWords(r.band.from)} to ${hourWords(r.band.to)})` : ''}`
      : r.type === 'saturday' ? 'Saturday hours' : r.type === 'sunday' ? 'Sunday hours' : r.type === 'public_holiday' ? 'Public holiday hours'
      : r.type === 'minimum_shift' ? `Not worked: paid to reach the award's shortest shift${ctx.minEngagementHours ? ` of ${+ctx.minEngagementHours.toFixed(2)} hours` : ''}, at the rate of the last hour worked`
      : `Overtime on ${dayWords[r.day]} (${r.ot?.cause === 'week' ? (r.ot.limit?.agreed ? `past the ${+r.ot.limit.hours.toFixed(2)} hours a week agreed with them` : `past ${ORDINARY_WEEK_HOURS} hours in the week`) : 'past 8 hours in the shift'})${r.ot && r.ot.firstHours ? (r.ot.first ? `, at the rate for the first ${r.ot.firstHours} hours of overtime` : `, at the rate after the first ${r.ot.firstHours} hours of overtime`) : ''}`
    const rateWords = !known
      ? `the award's rate for this time is UNKNOWN (Aria could not verify it), so it is paid at no less than ${UNKNOWN_CELL_FLOOR_MULTIPLIER} times the ordinary rate. Check it`
      : `${pctWords(r.multiplier!)} of the minimum rate${r.flat ? ` plus $${(r.flat / 100).toFixed(2)} an hour` : ''}${casual && r.type !== 'overtime' ? ', which includes the 25% casual loading' : ''}`
    const extra = [
      r.ot?.cause === 'week' && !r.ot.limit?.agreed ? `Counted week by week. The award can let a shop average ${ORDINARY_WEEK_HOURS} hours over up to 4 weeks, but Aria has no roster like that on record for this shop.` : '',
      r.ot?.cause === 'week' && r.ot.limit?.agreed ? `If they agreed in writing to the extra hours before the shift ended, those are ordinary hours, up to ${ORDINARY_WEEK_HOURS} a week: Aria has no record of that. Check this line.` : '',
      r.weekUnverified ? `UNVERIFIED: these hours are past ${ORDINARY_WEEK_HOURS} in the week. Aria could not read this award’s rule on weekly overtime, so none is added. Check this line.` : '',
      r.ot?.ownRateHigher ? 'The rate for the time of day is paid because it is higher than the overtime rate.' : '',
      r.ot && r.ot.tierVerified === false ? `UNVERIFIED: Aria could not read this award's overtime clause, so where the first ${r.ot.firstHours} hours of overtime end has not been checked against it. Check this line.` : '',
      casual && r.type === 'overtime' && known ? 'The casual overtime rate is the award\u2019s own figure; how much of it is casual loading is unknown.' : '',
      !ctx.employmentKnown ? `Employment type is not recorded, so the higher of the full-time/part-time and casual rates is paid (${casual ? 'casual' : 'full-time/part-time'}). Check it.` : '',
      r.noRate ? 'No pay rate is on file, so the award minimum is paid.' : r.raised ? 'The rate on file was below the award minimum for this time, so the award minimum is paid.' : '',
      r.holidayUnknown ? `Aria does not know whether ${[...r.dates].sort().join(', ')} is a public holiday, so the public holiday rate is paid. Check it.` : '',
      ctx.juniorWords ? `The award minimum used for this person is a junior rate. ${ctx.juniorWords}` : '',
    ].filter(Boolean).join(' ')
    // The casual loading inside the line: 25% of the base rate, where the paid rate is the award's percentage of that base.
    const loading = !casual ? null : !known || r.type === 'overtime' ? null : Math.round(cents[i] * ((r.rate - r.flat) / r.rate) * ((c.ordinary - 1) / r.multiplier!))
    return {
      type: r.type, day: r.day, hours: +r.hours.toFixed(4), rate_cents: +r.rate.toFixed(4), multiplier: r.multiplier, flat_cents: r.flat, cents: cents[i],
      reason: `${what}: ${rateWords} (${awardWords}).${extra ? ' ' + extra : ''}`,
      award: ctx.award, employment: ctx.col, casual_loading_cents: loading, junior: !!ctx.juniorWords, raised_to_award_minimum: r.raised && !r.noRate,
      ...(r.ot && r.ot.tierVerified != null ? { overtime_tier: r.ot.tierVerified ? 'verified' as const : 'unverified' as const } : {}),
    }
  })
  if (missedLine && missedCents > 0) lines.push({
    type: 'missed_meal', day: rows[0]?.day ?? 'weekday', hours: +missedLine.hours.toFixed(4), rate_cents: +missedLine.rate.toFixed(4), multiplier: missedLine.pct, flat_cents: 0, cents: missedCents,
    reason: `No meal break was recorded: the award adds ${pctWords(missedLine.pct)} of the ordinary hourly rate for each hour worked past ${+missedLine.afterHours.toFixed(2)} hours (${awardWords}).`,
    award: ctx.award, employment: ctx.col, casual_loading_cents: null, junior: !!ctx.juniorWords, raised_to_award_minimum: false,
  })
  return lines
}

/** The lowest the award allows for one ordinary hour of this kind (cents), for the given column. */
export function awardHourFloorCents(award: VerifiedAwardKind, col: PayEmployment, kind: DayKind): number | null {
  const a = VERIFIED_AWARDS[award]
  const pct = a[col][kind === 'weekday' ? 'ordinary' : kind]
  return pct == null ? null : Math.round(a.min_hourly * 100 * pct)
}
