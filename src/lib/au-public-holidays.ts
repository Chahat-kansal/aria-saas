/**
 * FIX-MONEY-1 — THE ONE AUSTRALIAN PUBLIC-HOLIDAY TABLE, per state, with an honest end.
 *
 * Before this file there were six hand-typed copies (award-rates.ts, roster.ts, payroll.ts's
 * month/day rules, external-apis.ts, schedule-agent.ts, waste-elimination-agent.ts) and every one
 * stopped at 2026. Past that, every day was silently "ordinary" — a Christmas 2027 shift would have
 * been costed and paid at the weekday rate with nothing on screen saying so.
 *
 * SOURCES (official, read 2026-12-20 — re-read them, never this comment, when extending):
 *   2026, all states  https://www.fairwork.gov.au/employment-conditions/public-holidays/2026-public-holidays
 *   2027, all states  https://www.fairwork.gov.au/employment-conditions/public-holidays/2027-public-holidays
 *                     (NSW 2027 cross-checked: https://www.nsw.gov.au/about-nsw/public-holidays)
 *   2028, VIC only    https://business.vic.gov.au/business-information/public-holidays/victorian-public-holidays-2028
 *   2028, other states: NOT published by Fair Work at the time of reading (the 2028 page returned an
 *   error) and NSW's page listed 2027 only — so those states' coverage ENDS at 2027-12-31 and every
 *   2028 date there is UNKNOWN, not ordinary.
 *   2025-12-25 / 2025-12-26: carried over from the previous table (Thu/Fri, no substitute days).
 *
 * WHAT IS NOT A STATEWIDE DAY: part-day holidays (Christmas Eve / New Year's Eve evenings in NT, SA,
 * QLD) are recorded with `part_day` and regional ones (Royal Queensland Show — Brisbane only; Royal
 * Hobart Regatta/Show and Recreation Day — parts of TAS; Easter Tuesday — TAS public service) with
 * `regional`. `isAuPublicHoliday` does not count either as a whole-day statewide holiday.
 *
 * NOT YET FIXED BY LAW: VIC's "Friday before the AFL Grand Final" for 2027 and 2028 depends on the
 * AFL fixture. Until it is added here, every Friday in its possible window answers UNKNOWN.
 */

export type AuState = 'ACT' | 'NSW' | 'NT' | 'QLD' | 'SA' | 'TAS' | 'VIC' | 'WA'
export const AU_STATES: readonly AuState[] = ['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA']

export interface AuPublicHoliday {
  date: string
  name: string
  states: readonly AuState[]
  /** e.g. '19:00-24:00' — not a whole-day holiday. */
  part_day?: string
  /** Only part of the state observes it. */
  regional?: string
}

const ALL = AU_STATES
const ex = (...not: AuState[]): AuState[] => AU_STATES.filter(s => !not.includes(s))

export const AU_PUBLIC_HOLIDAYS: readonly AuPublicHoliday[] = [
  // ── 2025 tail ──
  { date: '2025-12-25', name: 'Christmas Day', states: ALL },
  { date: '2025-12-26', name: 'Boxing Day', states: ex('SA') },
  { date: '2025-12-26', name: 'Proclamation Day', states: ['SA'] },

  // ── 2026 (Fair Work 2026 page) ──
  { date: '2026-01-01', name: "New Year's Day", states: ALL },
  { date: '2026-01-26', name: 'Australia Day', states: ALL },
  { date: '2026-02-09', name: 'Royal Hobart Regatta', states: ['TAS'], regional: 'certain areas incl. Hobart' },
  { date: '2026-03-02', name: 'Labour Day', states: ['WA'] },
  { date: '2026-03-09', name: 'Canberra Day', states: ['ACT'] },
  { date: '2026-03-09', name: 'Adelaide Cup Day', states: ['SA'] },
  { date: '2026-03-09', name: 'Eight Hours Day', states: ['TAS'] },
  { date: '2026-03-09', name: 'Labour Day', states: ['VIC'] },
  { date: '2026-04-03', name: 'Good Friday', states: ALL },
  { date: '2026-04-04', name: 'Easter Saturday', states: ex('TAS', 'WA') },
  { date: '2026-04-05', name: 'Easter Sunday', states: ex('TAS') },
  { date: '2026-04-06', name: 'Easter Monday', states: ALL },
  { date: '2026-04-07', name: 'Easter Tuesday', states: ['TAS'], regional: 'generally Tasmanian Public Service only' },
  { date: '2026-04-25', name: 'Anzac Day', states: ALL },
  { date: '2026-04-27', name: 'Anzac Day (additional)', states: ['ACT', 'NSW', 'WA'] },
  { date: '2026-05-04', name: 'May Day', states: ['NT'] },
  { date: '2026-05-04', name: 'Labour Day', states: ['QLD'] },
  { date: '2026-06-01', name: 'Reconciliation Day', states: ['ACT'] },
  { date: '2026-06-01', name: 'Western Australia Day', states: ['WA'] },
  { date: '2026-06-08', name: "King's Birthday", states: ['ACT', 'NSW', 'NT', 'SA', 'TAS', 'VIC'] },
  { date: '2026-08-03', name: 'Picnic Day', states: ['NT'] },
  { date: '2026-08-12', name: 'Royal Queensland Show', states: ['QLD'], regional: 'Brisbane area only' },
  { date: '2026-09-25', name: 'Friday before AFL Grand Final', states: ['VIC'] },
  { date: '2026-09-28', name: "King's Birthday", states: ['WA'] },
  { date: '2026-10-05', name: 'Labour Day', states: ['ACT', 'NSW', 'SA'] },
  { date: '2026-10-05', name: "King's Birthday", states: ['QLD'] },
  { date: '2026-10-22', name: 'Royal Hobart Show', states: ['TAS'], regional: 'certain areas incl. Hobart' },
  { date: '2026-11-02', name: 'Recreation Day', states: ['TAS'], regional: 'areas not observing Royal Hobart Regatta' },
  { date: '2026-11-03', name: 'Melbourne Cup', states: ['VIC'] },
  { date: '2026-12-24', name: 'Christmas Eve', states: ['NT', 'SA'], part_day: '19:00-24:00' },
  { date: '2026-12-24', name: 'Christmas Eve', states: ['QLD'], part_day: '18:00-24:00' },
  { date: '2026-12-25', name: 'Christmas Day', states: ALL },
  { date: '2026-12-26', name: 'Boxing Day', states: ex('SA', 'TAS') },
  { date: '2026-12-26', name: 'Proclamation Day holiday', states: ['SA'] },
  { date: '2026-12-28', name: 'Boxing Day (additional)', states: ex('SA', 'TAS') },
  { date: '2026-12-28', name: 'Proclamation Day holiday (additional)', states: ['SA'] },
  { date: '2026-12-28', name: 'Boxing Day', states: ['TAS'] },
  { date: '2026-12-31', name: "New Year's Eve", states: ['NT', 'SA'], part_day: '19:00-24:00' },

  // ── 2027 (Fair Work 2027 page) ──
  { date: '2027-01-01', name: "New Year's Day", states: ALL },
  { date: '2027-01-26', name: 'Australia Day', states: ALL },
  { date: '2027-02-08', name: 'Royal Hobart Regatta', states: ['TAS'], regional: 'certain areas' },
  { date: '2027-03-01', name: 'Labour Day', states: ['WA'] },
  { date: '2027-03-08', name: 'Canberra Day', states: ['ACT'] },
  { date: '2027-03-08', name: 'Adelaide Cup Day', states: ['SA'] },
  { date: '2027-03-08', name: 'Eight Hours Day', states: ['TAS'] },
  { date: '2027-03-08', name: 'Labour Day', states: ['VIC'] },
  { date: '2027-03-26', name: 'Good Friday', states: ALL },
  { date: '2027-03-27', name: 'Easter Saturday', states: ex('TAS', 'WA') },
  { date: '2027-03-28', name: 'Easter Sunday', states: ex('TAS') },
  { date: '2027-03-29', name: 'Easter Monday', states: ALL },
  { date: '2027-03-30', name: 'Easter Tuesday', states: ['TAS'], regional: 'generally Tasmanian Public Service only' },
  { date: '2027-04-25', name: 'Anzac Day', states: ['NSW', 'SA', 'TAS', 'VIC', 'WA'] },
  { date: '2027-04-25', name: 'Additional public holiday for Anzac Day', states: ['ACT'] },
  { date: '2027-04-26', name: 'Anzac Day', states: ['ACT', 'NT', 'QLD'] },
  { date: '2027-04-26', name: 'Additional public holiday for Anzac Day', states: ['NSW', 'WA'] },
  { date: '2027-05-03', name: 'May Day', states: ['NT'] },
  { date: '2027-05-03', name: 'Labour Day', states: ['QLD'] },
  { date: '2027-05-31', name: 'Reconciliation Day', states: ['ACT'] },
  { date: '2027-06-07', name: 'Western Australia Day', states: ['WA'] },
  { date: '2027-06-14', name: "King's Birthday", states: ['ACT', 'NSW', 'NT', 'SA', 'TAS', 'VIC'] },
  { date: '2027-08-02', name: 'Picnic Day', states: ['NT'] },
  { date: '2027-08-11', name: 'Royal Queensland Show', states: ['QLD'], regional: 'Brisbane area only' },
  { date: '2027-09-27', name: "King's Birthday", states: ['WA'] },
  { date: '2027-10-04', name: 'Labour Day', states: ['ACT', 'NSW', 'SA'] },
  { date: '2027-10-04', name: "King's Birthday", states: ['QLD'] },
  { date: '2027-10-21', name: 'Royal Hobart Show', states: ['TAS'], regional: 'certain areas incl. Hobart' },
  { date: '2027-11-01', name: 'Recreation Day', states: ['TAS'], regional: 'areas not observing Royal Hobart Regatta' },
  { date: '2027-11-02', name: 'Melbourne Cup', states: ['VIC'] },
  { date: '2027-12-24', name: 'Christmas Eve', states: ['NT', 'SA'], part_day: '19:00-24:00' },
  { date: '2027-12-24', name: 'Christmas Eve', states: ['QLD'], part_day: '18:00-24:00' },
  { date: '2027-12-25', name: 'Christmas Day', states: ALL },
  { date: '2027-12-26', name: 'Boxing Day', states: ex('SA', 'TAS') },
  { date: '2027-12-26', name: 'Proclamation Day holiday', states: ['SA'] },
  { date: '2027-12-27', name: 'Additional public holiday for Christmas Day', states: ALL },
  { date: '2027-12-28', name: 'Additional public holiday for Boxing Day', states: ex('SA', 'TAS') },
  { date: '2027-12-28', name: 'Additional public holiday for Proclamation Day holiday', states: ['SA'] },
  { date: '2027-12-28', name: 'Boxing Day', states: ['TAS'] },
  { date: '2027-12-31', name: "New Year's Eve", states: ['NT', 'SA'], part_day: '19:00-24:00' },

  // ── 2028, VIC only (business.vic.gov.au 2028 page) ──
  { date: '2028-01-01', name: "New Year's Day", states: ['VIC'] },
  { date: '2028-01-03', name: "New Year's Day (replacement)", states: ['VIC'] },
  { date: '2028-01-26', name: 'Australia Day', states: ['VIC'] },
  { date: '2028-03-13', name: 'Labour Day', states: ['VIC'] },
  { date: '2028-04-14', name: 'Good Friday', states: ['VIC'] },
  { date: '2028-04-15', name: 'Saturday before Easter Sunday', states: ['VIC'] },
  { date: '2028-04-16', name: 'Easter Sunday', states: ['VIC'] },
  { date: '2028-04-17', name: 'Easter Monday', states: ['VIC'] },
  { date: '2028-04-25', name: 'Anzac Day', states: ['VIC'] },
  { date: '2028-06-12', name: "King's Birthday", states: ['VIC'] },
  { date: '2028-11-07', name: 'Melbourne Cup', states: ['VIC'] },
  { date: '2028-12-25', name: 'Christmas Day', states: ['VIC'] },
  { date: '2028-12-26', name: 'Boxing Day', states: ['VIC'] },
]

/** The span each state's rows are complete for. Outside it the answer is UNKNOWN. */
export const AU_HOLIDAY_COVERAGE: Readonly<Record<AuState, { from: string; to: string }>> = {
  ACT: { from: '2025-12-25', to: '2027-12-31' },
  NSW: { from: '2025-12-25', to: '2027-12-31' },
  NT: { from: '2025-12-25', to: '2027-12-31' },
  QLD: { from: '2025-12-25', to: '2027-12-31' },
  SA: { from: '2025-12-25', to: '2027-12-31' },
  TAS: { from: '2025-12-25', to: '2027-12-31' },
  VIC: { from: '2025-12-25', to: '2028-12-31' },
  WA: { from: '2025-12-25', to: '2027-12-31' },
}

/** Dates inside coverage whose status is not yet fixed by law (VIC AFL Grand Final eve, 2027/2028). */
const PENDING: ReadonlyArray<{ state: AuState; from: string; to: string; weekday: number; why: string }> = [
  { state: 'VIC', from: '2027-09-17', to: '2027-10-01', weekday: 5, why: 'Friday before the AFL Grand Final — date subject to the AFL schedule' },
  { state: 'VIC', from: '2028-09-15', to: '2028-09-29', weekday: 5, why: 'Friday before the AFL Grand Final — date subject to the AFL schedule' },
]

/** 'Victoria' / 'vic' / ' VIC ' → 'VIC'. Anything unrecognised → null (never a guess). */
export function normaliseAuState(raw: string | null | undefined): AuState | null {
  const s = String(raw ?? '').trim().toUpperCase().replace(/\./g, '')
  if (!s) return null
  if ((AU_STATES as readonly string[]).includes(s)) return s as AuState
  const names: Record<string, AuState> = {
    'AUSTRALIAN CAPITAL TERRITORY': 'ACT', 'NEW SOUTH WALES': 'NSW', 'NORTHERN TERRITORY': 'NT',
    QUEENSLAND: 'QLD', 'SOUTH AUSTRALIA': 'SA', TASMANIA: 'TAS', VICTORIA: 'VIC', 'WESTERN AUSTRALIA': 'WA',
  }
  return names[s] ?? null
}

const ymd = (date: string) => String(date).slice(0, 10)
const weekdayOf = (date: string) => new Date(ymd(date) + 'T12:00:00Z').getUTCDay()

/**
 * Is `date` (YYYY-MM-DD, the venue's local date) a whole-day statewide public holiday in `state`?
 *   true  — it is
 *   false — it is not, and the table is complete for that date
 *   null  — UNKNOWN: outside the table's coverage for that state, or not yet fixed by law.
 * Callers must surface null as "unknown" — never treat it as an ordinary day.
 */
export function isAuPublicHoliday(date: string, state: AuState): boolean | null {
  const d = ymd(date)
  const cov = AU_HOLIDAY_COVERAGE[state]
  if (!cov || d < cov.from || d > cov.to) return null
  const hit = AU_PUBLIC_HOLIDAYS.some(h => h.date === d && h.states.includes(state) && !h.part_day && !h.regional)
  if (hit) return true
  if (PENDING.some(p => p.state === state && d >= p.from && d <= p.to && weekdayOf(d) === p.weekday)) return null
  return false
}

/** Whole-day statewide holiday dates for `state`, sorted. Coverage limits apply — see AU_HOLIDAY_COVERAGE. */
export function auPublicHolidayDates(state: AuState): string[] {
  return [...new Set(AU_PUBLIC_HOLIDAYS
    .filter(h => h.states.includes(state) && !h.part_day && !h.regional)
    .map(h => h.date))].sort()
}

/** Whole-day statewide holidays for `state` with names, sorted by date. */
export function auPublicHolidaysFor(state: AuState): Array<{ date: string; name: string }> {
  return AU_PUBLIC_HOLIDAYS
    .filter(h => h.states.includes(state) && !h.part_day && !h.regional)
    .map(h => ({ date: h.date, name: h.name }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * M15 — a business day as the ATO counts them for super: not a weekend, and not a public holiday for the WHOLE of ANY state or territory, wherever the
 * shop is (ato.gov.au, "Payment deadlines for Payday Super", read 27 Dec 2026). A date nobody has fixed yet counts as a business day, so a due date can
 * come out a day early, never a day late.
 */
export function isAtoBusinessDay(date: string): boolean {
  const day = weekdayOf(date)
  return day !== 0 && day !== 6 && !AU_STATES.some(s => isAuPublicHoliday(date, s) === true)
}
/** The nth business day after `date`. The day itself is day 0. */
export function addAtoBusinessDays(date: string, n: number): string {
  let d = new Date(ymd(date) + 'T12:00:00Z')
  for (let left = n; left > 0;) { d = new Date(d.getTime() + 86_400_000); if (isAtoBusinessDay(d.toISOString().slice(0, 10))) left-- }
  return d.toISOString().slice(0, 10)
}
/** M15B — true when a day after `from`, up to `to`, was counted only because some state has not published its holidays: the real date may then be later. */
export function atoHolidaysUnknown(from: string, to: string): boolean {
  for (let d = new Date(ymd(from) + 'T12:00:00Z').getTime() + 86_400_000; ; d += 86_400_000) {
    const day = new Date(d).toISOString().slice(0, 10)
    if (day > ymd(to)) return false
    if (isAtoBusinessDay(day) && AU_STATES.some(s => isAuPublicHoliday(day, s) === null)) return true
  }
}
