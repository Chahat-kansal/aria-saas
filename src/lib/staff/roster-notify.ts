import { localWallClock } from './award-pay'

/**
 * REPAIR-6 P7 — the shift lines in the roster-published SMS and email, on the VENUE's clock.
 *
 * /api/staff/roster/publish printed `start_time.slice(11, 16)` — the UTC hours of a zoned instant —
 * and a day label from `new Date(...).toLocaleDateString()` in the SERVER's zone. On Vercel (UTC) a
 * Melbourne 7:00 am Monday shift was announced as "Sun 20:00". Same wording as before; the times and
 * days are now the venue's (businesses.timezone via resolveBusinessTimezone, the zone FIX-ROSTER-TZ's
 * summariseRoster already uses). A naive local string (no zone) is read as already-local, exactly as
 * localWallClock does for the award engine.
 */
type ShiftTimes = { start_time: string; end_time: string }

function dayLabel(wall: string, style: 'long' | 'short'): string {
  // Noon UTC on the wall-clock date, formatted in UTC: the label is the calendar date itself.
  return new Date(wall.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: style, day: 'numeric', month: 'short', timeZone: 'UTC' })
}

export function shiftNoticeParts(s: ShiftTimes, timezone: string | null | undefined, style: 'long' | 'short') {
  const start = localWallClock(s.start_time, timezone)
  const end = localWallClock(s.end_time, timezone)
  return { day: dayLabel(start, style), start: start.slice(11, 16), end: end.slice(11, 16) }
}

/** One SMS segment: "Mon, 21 Dec 07:00-15:00" (the en-AU shape the route already produced). */
export function shiftSmsText(s: ShiftTimes, timezone: string | null | undefined): string {
  const p = shiftNoticeParts(s, timezone, 'short')
  return `${p.day} ${p.start}-${p.end}`
}
