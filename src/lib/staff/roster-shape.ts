/**
 * ROSTER-ONE — the ONE shape a pos_rosters shift has, and the one reader that enforces it.
 *
 * pos_rosters.shifts is jsonb, so nothing in the database stops a writer storing something else. Live on
 * 23 Dec 2026 all 211 rows held hourly blocks ({day, hour, staff_id}) from schedule-agent.ts: no
 * start_time, and staff_id is a till login (pos_staff), not a staff record. RosterGrid, ShiftCard and the
 * staff portal call `s.start_time.slice(...)` and would crash on every one.
 *
 * THE SHAPE: ShiftEntry (roster.ts), with start_time / end_time as NAIVE VENUE WALL-CLOCK strings
 * 'YYYY-MM-DDTHH:MM:00'. A zoned instant (older "copy last week" rows) is turned into the venue's wall clock.
 *
 * Pure and client-safe: no database, no server imports.
 */
import type { ShiftEntry } from './roster'
import { localWallClock } from './award-pay'
import { readParts } from './shift-parts'
import { addDaysYmd, toAESTHourStart } from '@/lib/date-au'

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d/
const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export interface UsableShifts {
  shifts: ShiftEntry[]
  /** Rows that could not be read as a shift. Said on screen, never silently dropped. */
  skipped: number
}

/** 'YYYY-MM-DDTHH:MM:00' on the venue's clock. */
export function naiveWall(iso: string, timezone?: string | null): string {
  return localWallClock(iso, timezone) + ':00'
}

/** The true instant of a stored shift time: a zoned string as it is, a naive one on the venue's clock. */
export function shiftInstant(iso: string, timezone?: string | null): Date {
  if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(iso)) return new Date(iso)
  const hourStart = toAESTHourStart(iso.slice(0, 10), Number(iso.slice(11, 13)), timezone)
  return new Date(Date.parse(hourStart) + Number(iso.slice(14, 16)) * 60_000)
}

/** The same clock time `days` later. Calendar maths only, so a daylight-saving change cannot move it. */
export function moveShiftTime(iso: string, days: number, timezone?: string | null): string {
  const wall = naiveWall(iso, timezone)
  return addDaysYmd(wall.slice(0, 10), days) + wall.slice(10)
}

/** TEAM-5 — a finish at or before the start is after midnight, so it is on the next day. Both as 'HH:MM'. */
export const finishDay = (day: string, start: string, end: string): string => (end <= start ? addDaysYmd(day, 1) : day)

/** 0 = Sunday … 6 = Saturday, from the shift's own calendar date — never the device's or server's zone. */
export function shiftWeekday(iso: string, timezone?: string | null): number {
  return new Date(localWallClock(iso, timezone).slice(0, 10) + 'T12:00:00Z').getUTCDay()
}

function wallHours(start: string, end: string, breakMinutes: number): number {
  const mins = (Date.parse(end.slice(0, 16) + ':00Z') - Date.parse(start.slice(0, 16) + ':00Z')) / 60_000 - breakMinutes
  return Math.max(0, +(mins / 60).toFixed(2))
}

/** One stored row as a shift, or null when it is not one. */
export function toShift(raw: unknown, index = 0, timezone?: string | null): ShiftEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const staffId = r.staff_member_id
  if (typeof staffId !== 'string' || !staffId) return null
  if (typeof r.start_time !== 'string' || typeof r.end_time !== 'string') return null
  if (!DATE_TIME.test(r.start_time) || !DATE_TIME.test(r.end_time)) return null
  const start = naiveWall(r.start_time, timezone), end = naiveWall(r.end_time, timezone)
  if (end <= start) return null
  const breakMinutes = Number(r.break_minutes) || 0
  const hours = Number(r.hours)
  return {
    ...(r as unknown as ShiftEntry),
    id: r.id ? String(r.id) : `shift-${index}-${staffId}-${start.slice(0, 16)}`,
    staff_member_id: staffId,
    staff_name: String(r.staff_name ?? '').trim() || 'Staff member',
    staff_color: typeof r.staff_color === 'string' && r.staff_color ? r.staff_color : '#6366f1',
    outlet_id: r.outlet_id ? String(r.outlet_id) : null,
    area_id: r.area_id ? String(r.area_id) : null,
    area_name: r.area_name ? String(r.area_name) : null,
    role: r.role ? String(r.role) : null,
    start_time: start,
    end_time: end,
    break_minutes: breakMinutes,
    hours: hours > 0 ? hours : wallHours(start, end, breakMinutes),
    cost_cents: Number(r.cost_cents) || 0,
    notes: r.notes ? String(r.notes) : null,
    ai_generated: r.ai_generated === true,
    confirmed_by_staff: r.confirmed_by_staff === true,
    status: r.status === 'published' ? 'published' : 'scheduled',
    // TEAM-5 — only when they are there, so a shift without them reads back exactly as it was stored.
    ...('parts' in r ? { parts: readParts(r.parts, (Date.parse(end.slice(0, 16) + ':00Z') - Date.parse(start.slice(0, 16) + ':00Z')) / 60_000, breakMinutes) } : {}),
    ...('locked' in r ? { locked: r.locked === true } : {}),
  }
}

/** TEAM-1 — a published shift the owner took away. Kept beside the shifts so its person can be told, never read as a shift. */
export interface RemovedShift { removed_at: string; removed_shift: { id: string; staff: string; name: string; from: string; to: string } }

export function removedShifts(raw: unknown): RemovedShift[] {
  return (Array.isArray(raw) ? raw : []).filter((r): r is RemovedShift => !!r && typeof r === 'object' && typeof (r as RemovedShift).removed_at === 'string' && !!(r as RemovedShift).removed_shift)
}

export function usableShifts(raw: unknown, timezone?: string | null): UsableShifts {
  const gone = new Set<unknown>(removedShifts(raw))
  const rows = (Array.isArray(raw) ? raw : []).filter(r => !gone.has(r))
  const shifts = rows.map((r, i) => toShift(r, i, timezone)).filter((s): s is ShiftEntry => s !== null)
  return { shifts, skipped: rows.length - shifts.length }
}

/** pos_roster_templates rows also hold the old generator's shape: { staff_id, date, start_time: 'HH:MM' }. */
export function templateShifts(raw: unknown, timezone?: string | null): UsableShifts {
  const rows = Array.isArray(raw) ? raw : []
  const pad = (t: string) => { const m = HHMM.exec(t)!; return m[1].padStart(2, '0') + ':' + m[2] }
  return usableShifts(rows.map((r) => {
    const s = (r ?? {}) as Record<string, unknown>
    if (typeof s.staff_member_id === 'string' && s.staff_member_id) return s
    const st = String(s.start_time ?? ''), en = String(s.end_time ?? ''), date = String(s.date ?? '')
    if (typeof s.staff_id !== 'string' || !DATE.test(date) || !HHMM.test(st) || !HHMM.test(en)) return null
    return { ...s, staff_member_id: s.staff_id, start_time: `${date}T${pad(st)}:00`, end_time: `${date}T${pad(en)}:00`, ai_generated: true }
  }), timezone)
}

export function skippedNote(skipped: number): string | null {
  if (skipped <= 0) return null
  return skipped === 1
    ? '1 entry saved for this week has no usable person or start and end time, so it is not shown.'
    : `${skipped} entries saved for this week have no usable person or start and end time, so they are not shown.`
}

/** A staff_availability row as stored: the time someone CAN'T work. No times = the whole day. */
export interface AvailabilityRow {
  staff_member_id: string
  day_of_week: number | null
  specific_date?: string | null
  unavailable_from?: string | null
  unavailable_until?: string | null
  /** Older shape, kept: a row that says true is not a refusal. */
  available?: boolean | null
  /** TEAM-7 — only once the database has the column. Missing = it counts, as every row does today. */
  status?: string | null
}
/** A request still waiting, or turned down, does not keep anyone off the roster. */
export const availabilityCounts = (r: { status?: string | null }) => r.status == null || r.status === 'approved'

export function unavailableOn(row: AvailabilityRow, day: string): boolean {
  if (row.available === true) return false
  return row.specific_date ? row.specific_date === day : row.day_of_week === shiftWeekday(day)
}

/** "12:00–15:00", or null when it is the whole day. */
export function unavailableWindow(row: AvailabilityRow): string | null {
  if (!row.unavailable_from && !row.unavailable_until) return null
  return `${(row.unavailable_from ?? '00:00').slice(0, 5)}–${(row.unavailable_until ?? '23:59').slice(0, 5)}`
}

/** Does this shift fall in the time the person can't work? (Venue wall-clock times.) */
export function clashesWithAvailability(row: AvailabilityRow, start: string, end: string): boolean {
  if (!unavailableOn(row, start.slice(0, 10))) return false
  if (!unavailableWindow(row)) return true
  return (row.unavailable_from ?? '00:00').slice(0, 5) < (end.slice(0, 10) > start.slice(0, 10) ? '24:00' : end.slice(11, 16)) && (row.unavailable_until ?? '23:59').slice(0, 5) > start.slice(11, 16)
}
