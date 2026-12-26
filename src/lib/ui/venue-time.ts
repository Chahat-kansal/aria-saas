// PHONE-PASS P4 — how a stored instant is written on a screen: on the venue's clock, whatever the phone or server is set to.
// The database keeps UTC. `iso.slice(11, 16)` prints that UTC clock, so a 9 am start read as 22:00 the day before, and a
// date cut the same way was yesterday until about 11 am. Every owner or staff screen goes through these instead.
import { localWallClock } from '@/lib/staff/award-pay'
import { shiftInstant } from '@/lib/staff/roster-shape'
import { DEFAULT_TZ } from '@/lib/date-au'

type Tz = string | null | undefined
const wall = (iso: string, tz: Tz) => localWallClock(iso, tz || DEFAULT_TZ)

/** '09:30' */
export function venueHm(iso: string | null | undefined, tz: Tz): string {
  return iso ? wall(iso, tz).slice(11, 16) : '—'
}
/** '2026-12-23' — the venue's calendar date, for grouping and comparing. */
export function venueYmd(iso: string | null | undefined, tz: Tz): string {
  return iso ? wall(iso, tz).slice(0, 10) : ''
}
/** 'Wed, 23 Dec' (or your own parts) */
/** "9:41 am", as a person says it. */
export function venueTime(iso: string | null | undefined, tz: Tz): string {
  const [h, m] = venueHm(iso, tz).split(':').map(Number)
  return Number.isFinite(h) && Number.isFinite(m) ? `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` : ''
}

export function venueDay(iso: string | null | undefined, tz: Tz, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }): string {
  return iso ? new Date(venueYmd(iso, tz) + 'T12:00:00Z').toLocaleDateString('en-AU', { ...opts, timeZone: 'UTC' }) : '—'
}
/** 'Wed, 23 Dec, 09:30' */
export function venueDayTime(iso: string | null | undefined, tz: Tz): string {
  return iso ? venueDay(iso, tz) + ', ' + venueHm(iso, tz) : '—'
}

// A <input type="datetime-local"> gives a time with no zone. Sent as it is, the server (UTC) stores 9 am as 9 am UTC and the
// message, post or promotion runs at 8 pm. These two go either side of such a field.
/** What to put IN the field for a stored instant: '2026-12-23T09:30' on the venue's clock. */
export function toTypedTime(iso: string | null | undefined, tz: Tz): string {
  return iso ? wall(iso, tz) : ''
}
/** What to SEND for a typed time: the true instant, or null when the field is empty or unreadable. */
export function fromTypedTime(typed: string | null | undefined, tz: Tz): string | null {
  if (!typed) return null
  const at = shiftInstant(typed, tz || DEFAULT_TZ)
  return Number.isNaN(at.getTime()) ? null : at.toISOString()
}
