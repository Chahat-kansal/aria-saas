// FIX-ROUND-5 P2 — venue-local week maths for the Staff page (Schedule, Roster, Timesheets).
//
// THE BUG: the page built dates as `new Date(ymd + 'T00:00:00').toISOString().slice(0, 10)` — LOCAL
// midnight rendered as a UTC date. On an Australian phone (UTC+8 … +11) local midnight is the
// PREVIOUS day in UTC, so the "Mon–Sun" grid ran Sun–Sat and fetched / created shifts for the wrong
// dates. Timesheet windows sent naive `YYYY-MM-DDT00:00:00`, which the server (UTC) read as UTC
// midnight — 10–11 hours away from the venue's midnight.
//
// THE FIX composes the existing rail (src/lib/date-au.ts) — no fourth date implementation:
//   • "today" / "this Monday" come from the VENUE's clock (`businessToday(tz)`), not the device's;
//   • day arithmetic is pure calendar maths on YYYY-MM-DD (`addDaysYmd`), which no device zone can move;
//   • a day's window is sent as the TRUE UTC instants of the venue's local midnight
//     (`toAESTStart` / `toAESTEnd`), so the server's `new Date(param)` reads it exactly.

import { addDaysYmd, businessToday, toAESTStart, toAESTEnd } from '@/lib/date-au'

/** YYYY-MM-DD → 0 = Sunday … 6 = Saturday, read from the calendar date itself (zone-free). */
function weekdayOfYmd(ymd: string): number {
  return new Date(`${ymd}T00:00:00.000Z`).getUTCDay()
}

/** The Monday on or before a calendar date. */
export function mondayOf(ymd: string): string {
  return addDaysYmd(ymd, -((weekdayOfYmd(ymd) + 6) % 7))
}

/** This week's Monday on the venue's clock. */
export function venueMonday(tz?: string | null, at?: Date): string {
  return mondayOf(venueToday(tz, at))
}

/** Today on the venue's clock (`at` lets a test pin the instant). */
export function venueToday(tz?: string | null, at?: Date): string {
  return businessToday(tz, at)
}

/** Seven calendar dates, Monday first. */
export function weekDatesFrom(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysYmd(monday, i))
}

/** Move a week start by n weeks. */
export function shiftWeek(monday: string, n: number): string {
  return addDaysYmd(monday, n * 7)
}

/** The venue-local window [from 00:00 of `fromYmd`, to 23:59:59 of `toYmd`] as true UTC ISO instants. */
export function venueDayWindow(fromYmd: string, toYmd: string, tz?: string | null): { from: string; to: string } {
  return { from: toAESTStart(fromYmd, tz), to: toAESTEnd(toYmd, tz) }
}

// FIX-ROUND-6 P2 — the same bug class on other screens (payroll period, leave calendar, bookings
// calendar, report date picker). Those UIs hold calendar days as device-local `Date`s built with
// `new Date(y, m, d)` / `setDate(...)`, then read them back with `.toISOString().slice(0, 10)` — the
// UTC date of LOCAL midnight, i.e. the previous day on any Australian device. These two convert at
// the boundary so a screen can keep its Date-based grid while every date it shows or sends is the
// calendar date it means, and "today" is the venue's.

/** The calendar date a device-local Date names, read from its LOCAL fields (never via UTC). */
export function calendarYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** A device-local midnight Date for a calendar date — e.g. the venue's today for a Date-based grid. */
export function localDateOfYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d)
}
