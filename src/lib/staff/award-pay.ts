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
}

const READ_ON = '2026-12-20'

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

/** Local wall-clock 'YYYY-MM-DDTHH:MM' of an instant in a zone, or of a naive local string as-is. */
export function localWallClock(iso: string, timezone?: string | null): string {
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(iso)
  if (!hasZone || !timezone) return iso.slice(0, 16)
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(iso)).map(p => [p.type, p.value]))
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
}

/** Price one (award, column) combination of a shift. */
function priceOne(slices: Array<{ date: string; hour: number; hours: number }>, award: VerifiedAward, col: PayEmployment,
  rateCents: number | null, state: AuState, flags: Set<PayFlag>, unknownDates: Set<string>, floorHourly?: number): number {
  const c = award[col]
  const minCents = (floorHourly != null && floorHourly > 0 ? floorHourly : award.min_hourly) * 100
  // Relative scaling of the stored rate: stored rate is this person's ORDINARY rate for this column.
  const rel = (pct: number) => (rateCents != null ? rateCents * (pct / c.ordinary) : 0)
  const hourCents = (pct: Pct, flat: number): number => {
    if (pct == null) {
      flags.add('cell_unknown')
      const stored = rateCents != null ? rateCents * UNKNOWN_CELL_FLOOR_MULTIPLIER : 0
      return Math.max(stored, minCents * c.ordinary * UNKNOWN_CELL_FLOOR_MULTIPLIER) + flat
    }
    const relative = rel(pct) + flat
    const floor = minCents * pct + flat
    if (rateCents != null && relative + 1e-9 < floor) flags.add('award_floor_applied')
    return Math.max(relative, floor)
  }
  let worked = 0
  let total = 0
  for (const s of slices) {
    const { kind, holidayUnknown } = dayKindOf(s.date, state)
    if (holidayUnknown) { flags.add('holiday_unknown'); unknownDates.add(s.date) }
    // Penalty for the time itself.
    let pct: Pct; let flat = 0
    if (kind === 'weekday') {
      const band = c.weekday_bands.find(b => s.hour >= b.from && s.hour < b.to)
      pct = band ? band.pct : c.ordinary
      flat = band ? band.flat_cents : 0
    } else pct = c[kind]
    const penalty = hourCents(pct, flat)
    // Overtime: worked hours past 8 in this shift. Never paid below the time's own penalty.
    const otHours = Math.max(0, Math.min(s.hours, worked + s.hours - 8))
    const ordHours = s.hours - otHours
    let otRate = penalty
    if (otHours > 0) {
      const into = Math.max(0, worked - 8) // OT hours already worked before this slice
      const o = c.overtime
      const otPct: Pct = kind === 'public_holiday' ? o.public_holiday
        : kind === 'sunday' ? o.sunday
        : kind === 'saturday' ? (into < o.first_hours ? o.saturday_first : o.saturday_after)
        : (into < o.first_hours ? o.weekday_first : o.weekday_after)
      otRate = Math.max(penalty, hourCents(otPct, 0))
    }
    total += ordHours * penalty + otHours * otRate
    worked += s.hours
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
  const slices: Array<{ date: string; hour: number; hours: number }> = []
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
  if (topup > 0 && slices.length) { const last = slices[slices.length - 1]; slices.push({ date: last.date, hour: last.hour, hours: topup }); flags.add('min_engagement_topup') }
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
  for (const k of awards) for (const col of emp.cols) {
    const f = new Set<PayFlag>()
    const v = priceOne(slices, VERIFIED_AWARDS[k], col, rate, input.state, f, unknownDates, input.floor?.[k])
    if (v > best) { best = v; bestFlags = f }
  }
  for (const f of bestFlags) flags.add(f)
  best = Math.max(0, best)
  // TEAM-3 — a meal break not given: the award's extra on the ORDINARY hourly rate (the stored rate, never under the award's own).
  let missed = 0
  if (input.missedMeal && input.missedMeal.pct > 0 && paid > input.missedMeal.afterHours + 1e-9) {
    const ordinary = Math.max(rate ?? 0, ...awards.flatMap(k => emp.cols.map(col => (input.floor?.[k] ?? VERIFIED_AWARDS[k].min_hourly) * 100 * VERIFIED_AWARDS[k][col].ordinary)))
    missed = Math.round(ordinary * input.missedMeal.pct * (paid - input.missedMeal.afterHours))
    best += missed; flags.add('missed_meal_extra')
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
  }
}

/** The lowest the award allows for one ordinary hour of this kind (cents), for the given column. */
export function awardHourFloorCents(award: VerifiedAwardKind, col: PayEmployment, kind: DayKind): number | null {
  const a = VERIFIED_AWARDS[award]
  const pct = a[col][kind === 'weekday' ? 'ordinary' : kind]
  return pct == null ? null : Math.round(a.min_hourly * 100 * pct)
}
