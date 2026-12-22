/**
 * PARITY-14+15 P1 (N4, N5) — HAND THINGS TO THE OWNER'S OWN PHONE APPS.
 *
 *   · N4 device calendar: an .ics file the phone opens in its own Calendar ("Add event"). Aria never
 *     writes to the owner's calendar itself — the owner taps Add.
 *   · N5 message drafts: sms: / mailto: links that open the phone's own Messages / Mail app with the
 *     drafted words filled in. NOTHING is sent by Aria: the owner presses Send in their own app, from
 *     their own number. (So this never touches ClickSend, and never contacts anyone on its own.)
 *
 * Pure and dependency-free so the eval can run every branch.
 */
import { shiftInstant, usableShifts } from '@/lib/staff/roster-shape'

/* ── ICS (RFC 5545) ─────────────────────────────────────────────────────────────────────────── */

export interface IcsEvent {
  uid: string
  title: string
  /** All-day when `date` (YYYY-MM-DD) is given; timed when `start` (ISO instant) is given. */
  date?: string
  start?: string
  /** Minutes; timed events only. Default 60. */
  durationMin?: number
  description?: string
  location?: string
  /** Minutes before to remind. Default 60 (timed) / none (all-day). */
  alarmMin?: number | null
}

/** RFC 5545 §3.3.11 TEXT escaping: backslash, semicolon, comma, newline. */
export function icsEscape(s: string): string {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

/** RFC 5545 §3.1: lines longer than 75 octets are folded with CRLF + one space. */
export function foldLine(line: string): string {
  const bytes = Buffer.from(line, 'utf8')
  if (bytes.length <= 75) return line
  const parts: string[] = []
  let cur = ''
  let curLen = 0
  for (const ch of line) {
    const l = Buffer.byteLength(ch, 'utf8')
    const limit = parts.length === 0 ? 75 : 74
    if (curLen + l > limit) { parts.push(cur); cur = ''; curLen = 0 }
    cur += ch; curLen += l
  }
  if (cur) parts.push(cur)
  return parts.join('\r\n ')
}

function utcStamp(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) throw new Error('bad date: ' + iso)
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function dayStamp(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('bad day: ' + date)
  return date.replace(/-/g, '')
}

function nextDay(date: string): string {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

export function buildIcs(events: IcsEvent[], now: Date = new Date()): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Aria OS//Owner app//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']
  for (const e of events) {
    lines.push('BEGIN:VEVENT')
    lines.push('UID:' + icsEscape(e.uid) + '@ariaos.site')
    lines.push('DTSTAMP:' + utcStamp(now.toISOString()))
    if (e.date) {
      lines.push('DTSTART;VALUE=DATE:' + dayStamp(e.date))
      lines.push('DTEND;VALUE=DATE:' + dayStamp(nextDay(e.date)))
    } else if (e.start) {
      const end = new Date(new Date(e.start).getTime() + (e.durationMin ?? 60) * 60_000).toISOString()
      lines.push('DTSTART:' + utcStamp(e.start))
      lines.push('DTEND:' + utcStamp(end))
    } else {
      throw new Error('event needs date or start')
    }
    lines.push('SUMMARY:' + icsEscape(e.title))
    if (e.description) lines.push('DESCRIPTION:' + icsEscape(e.description))
    if (e.location) lines.push('LOCATION:' + icsEscape(e.location))
    const alarm = e.alarmMin === undefined ? (e.start ? 60 : null) : e.alarmMin
    if (alarm !== null && alarm > 0) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape(e.title), 'TRIGGER:-PT' + Math.round(alarm) + 'M', 'END:VALARM')
    }
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldLine).join('\r\n') + '\r\n'
}

/* ── message drafts ─────────────────────────────────────────────────────────────────────────── */

/** AU mobile in any common form → E.164 (+614xxxxxxxx), or null when it is not a usable number. */
export function normaliseAuMobile(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').replace(/[\s()-]/g, '')
  if (!s) return null
  if (/^\+614\d{8}$/.test(s)) return s
  if (/^614\d{8}$/.test(s)) return '+' + s
  if (/^04\d{8}$/.test(s)) return '+61' + s.slice(1)
  if (/^\+\d{8,15}$/.test(s)) return s
  return null
}

/**
 * sms: link with a prefilled body. iOS reads `&body=`, Android reads `?body=`; `?&body=` is the form
 * both accept. The text is percent-encoded so a "&" or "#" in it cannot break the link.
 */
export function smsHref(phone: string, body: string): string {
  return 'sms:' + encodeURIComponent(phone).replace(/%2B/g, '+') + '?&body=' + encodeURIComponent(body)
}

export function mailtoHref(to: string, subject: string, body: string): string {
  return 'mailto:' + encodeURIComponent(to).replace(/%40/g, '@') + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body)
}

/** The draft to a staff member who has not clocked in. Kind, short, no blame — the owner edits it. */
export function lateStaffDraft(firstName: string, shiftStartLocal: string, venue: string): string {
  const n = String(firstName ?? '').trim() || 'there'
  return `Hi ${n}, just checking you're OK — you were rostered on at ${shiftStartLocal} at ${venue}. Are you on your way? Let me know either way. Thanks!`
}

/* ── who is late ────────────────────────────────────────────────────────────────────────────── */

export interface ScheduledShift { staffMemberId: string; name: string; startIso: string; endIso: string | null }
export interface ClockIn { staffMemberId: string | null; clockInIso: string }

export const LATE_GRACE_MIN = 10
/** A shift that started more than this long ago and still has no clock-in is a no-show, not "late" — still shown. */
export const LATE_LOOKBACK_MIN = 180

/**
 * Rostered shifts that started between LOOKBACK and GRACE minutes ago, whose person has no clock-in
 * from two hours before the shift's start onwards. Ended shifts are skipped. One row per person (their
 * earliest missed start).
 */
export function findLateStaff(shifts: ScheduledShift[], clockIns: ClockIn[], now: Date = new Date()): Array<ScheduledShift & { minutesLate: number }> {
  const t = now.getTime()
  const out = new Map<string, ScheduledShift & { minutesLate: number }>()
  for (const s of shifts) {
    const start = Date.parse(s.startIso)
    if (!Number.isFinite(start)) continue
    const mins = Math.floor((t - start) / 60_000)
    if (mins < LATE_GRACE_MIN || mins > LATE_LOOKBACK_MIN) continue
    if (s.endIso && Date.parse(s.endIso) <= t) continue
    const clocked = clockIns.some(c => c.staffMemberId === s.staffMemberId && Date.parse(c.clockInIso) >= start - 2 * 3_600_000)
    if (clocked) continue
    const prev = out.get(s.staffMemberId)
    if (!prev || start < Date.parse(prev.startIso)) out.set(s.staffMemberId, { ...s, minutesLate: mins })
  }
  return [...out.values()].sort((a, b) => b.minutesLate - a.minutesLate)
}

/**
 * Published hour-block rosters (pos_rosters.shifts: {day, hour, staff_id, staff_name}) → one shift
 * per person per day: first hour to last hour + 1. Draft rosters never reach here (caller filters).
 * `toIso(day, hour)` converts the venue wall clock to an instant (venue timezone).
 */
export function shiftsFromHourBlocks(
  blocks: Array<{ day?: unknown; hour?: unknown; staff_id?: unknown; staff_name?: unknown }>,
  day: string,
  toIso: (day: string, hour: number) => string,
): ScheduledShift[] {
  const by = new Map<string, { name: string; hours: number[] }>()
  for (const b of blocks) {
    if (b.day !== day || typeof b.staff_id !== 'string') continue
    const h = Number(b.hour)
    if (!Number.isInteger(h) || h < 0 || h > 23) continue
    const cur = by.get(b.staff_id) ?? { name: String(b.staff_name ?? '').trim() || 'A staff member', hours: [] }
    cur.hours.push(h)
    by.set(b.staff_id, cur)
  }
  return [...by.entries()].map(([id, v]) => {
    const first = Math.min(...v.hours)
    const last = Math.max(...v.hours)
    return { staffMemberId: id, name: v.name, startIso: toIso(day, first), endIso: last + 1 <= 23 ? toIso(day, last + 1) : null }
  })
}

/**
 * ROSTER-ONE — published rosters in the shape the roster grid and generator write (start_time / end_time).
 * loadPhoneActions read only the old hour blocks, so nobody on a real roster could ever show as late.
 */
export function shiftsFromRoster(raw: unknown, day: string, timezone: string): ScheduledShift[] {
  return usableShifts(raw, timezone).shifts.filter(s => s.start_time.slice(0, 10) === day).map(s => ({
    staffMemberId: s.staff_member_id, name: s.staff_name,
    startIso: shiftInstant(s.start_time, timezone).toISOString(), endIso: shiftInstant(s.end_time, timezone).toISOString(),
  }))
}

/* ── takings vs typical ─────────────────────────────────────────────────────────────────────── */

/**
 * "Typical by now": the median of the same weekday's takings up to the same time, over the last few
 * weeks. Days with no sales at all are left out (closed days). Fewer than 2 usable days → null: the
 * tile says "not enough history yet", never a made-up baseline (GROUNDING-TEETH).
 */
export function typicalSoFar(priorDays: Array<number | null>): number | null {
  const v = priorDays.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0).sort((a, b) => a - b)
  if (v.length < 2) return null
  const mid = Math.floor(v.length / 2)
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2
}

/** "+12% vs a typical Tuesday by now" — null when there is no honest baseline. */
export function vsTypical(today: number, typical: number | null): number | null {
  if (typical === null || !(typical > 0)) return null
  return Math.round(((today - typical) / typical) * 100)
}
