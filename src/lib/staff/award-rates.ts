// Moved verbatim from src/app/api/staff/award-rates/route.ts (MB1 P3) so the roster's
// underpays-nobody check reads the SAME table the award-rates route serves — one copy, not two.
// Values are unchanged. Nothing here is a statement of award compliance (decision #3, M165 open).
//
// FIX-MONEY-1 P2 — THIS IS NOW THE ONLY PLACE A PENALTY MULTIPLIER LIVES. roster.ts (cost preview)
// and payroll.ts (the ABA pay run) used to carry their own copies with Sunday at 2.00 while this
// table said 1.50 (retail) / 1.75 (hospitality) — the "N copies drift" pattern (RULE 16 #4), on
// money. Both now read this table, by the business's award (businesses.industry) and state
// (businesses.business_state). `evening` was payroll.ts's own 1.15 weekday 18:00–06:00 loading; it
// moved here unchanged so no multiplier is hard-coded anywhere else.
// ⚠ The VALUES are a hand-kept snapshot, not verified against the current Fair Work pay guides in
// this sprint (hospitality Sunday 1.75 looks like the CASUAL rate; full/part-time is 1.50 under the
// General Retail and Hospitality awards as commonly published). Changing a value is a money decision
// for the founder — see docs/aria/RUN-FIX-MONEY-1.md, PARKED.
import { auPublicHolidayDates, isAuPublicHoliday, type AuState } from '@/lib/au-public-holidays'

// AU Fair Work penalty multipliers (General Retail Industry Award + Hospitality Award)
export const AU_AWARD_RATES = {
  retail: {
    name: 'General Retail Industry Award 2020',
    levels: [
      { level: 'Level 1', base_hourly: 23.23 },
      { level: 'Level 2', base_hourly: 24.45 },
      { level: 'Level 3', base_hourly: 25.80 },
      { level: 'Level 4', base_hourly: 27.32 },
    ],
    multipliers: { weekday: 1.0, saturday: 1.25, sunday: 1.50, public_holiday: 2.25, overtime_1: 1.50, overtime_2: 2.0, evening: 1.15 },
  },
  hospitality: {
    name: 'Hospitality Industry (General) Award 2020',
    levels: [
      { level: 'Food & Bev Grade 1', base_hourly: 23.23 },
      { level: 'Food & Bev Grade 2', base_hourly: 24.45 },
      { level: 'Cook Grade 1', base_hourly: 25.80 },
      { level: 'Cook Grade 2', base_hourly: 27.32 },
    ],
    multipliers: { weekday: 1.0, saturday: 1.25, sunday: 1.75, public_holiday: 2.25, overtime_1: 1.50, overtime_2: 2.0, evening: 1.15 },
  },
}

// AU public holidays — VIC, whole-day, statewide. FIX-MONEY-1: this was a hand-typed 2025–2026 list
// that ended on 2026-12-26 and carried '2026-06-01' (WA Day / ACT Reconciliation Day — not a VIC
// holiday) while missing VIC's real King's Birthday (2026-06-08), AFL Grand Final eve (2026-09-25)
// and the 2026-12-28 Boxing Day substitute. It now reads the ONE official-source table in
// src/lib/au-public-holidays.ts. Its end is not "no more holidays": use isAuPublicHoliday() there,
// which answers null (unknown) past the table's coverage.
export const PUBLIC_HOLIDAYS: string[] = auPublicHolidayDates('VIC')

export type AwardKind = keyof typeof AU_AWARD_RATES
export type AwardDayType = 'weekday' | 'saturday' | 'sunday' | 'public_holiday'

// Moved from roster-underpay.ts (FIX-MONEY-1 P2) so roster.ts and payroll.ts can pick the award
// without importing the advisory check. roster-underpay.ts re-exports it unchanged.
const HOSPITALITY = ['cafe', 'café', 'restaurant', 'bakery', 'bar', 'pub', 'hospitality', 'hotel', 'catering', 'takeaway']

export function awardKindFor(industry: string | null | undefined): AwardKind {
  const i = String(industry ?? '').toLowerCase()
  return HOSPITALITY.some(h => i.includes(h)) ? 'hospitality' : 'retail'
}

/**
 * The award day type of a venue-local date (YYYY-MM-DD…) in `state`.
 * `holiday_unknown` is true when the holiday table cannot say (past its coverage, or a holiday not
 * yet fixed by law) — `day_type` is then the calendar day only, and callers must NOT present a
 * figure built on it as known. A Saturday/Sunday is not exempt: Christmas can fall on one.
 */
export function awardDayOf(date: string, state: AuState): { day_type: AwardDayType; holiday_unknown: boolean } {
  const d = String(date).slice(0, 10)
  const ph = isAuPublicHoliday(d, state)
  if (ph === true) return { day_type: 'public_holiday', holiday_unknown: false }
  const dow = new Date(d + 'T12:00:00Z').getUTCDay()
  const day_type: AwardDayType = dow === 0 ? 'sunday' : dow === 6 ? 'saturday' : 'weekday'
  return { day_type, holiday_unknown: ph === null }
}

export function awardMultipliers(kind: AwardKind) {
  return AU_AWARD_RATES[kind].multipliers
}
