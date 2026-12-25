/**
 * TEAM-7 (bar 24) — what somebody had already worked this week when a shift started, so the award engine can tell when they go
 * past the week's ordinary hours. Pure.
 *
 * The week is Monday to Sunday on the venue's clock. Every finished timesheet counts, approved or not and paid or not: which
 * hours were worked first does not depend on which pay run pays them. A shift belongs to the day it started. Leave is not
 * counted, because it is not time worked.
 */
import { localWallClock } from './award-pay'
import { mondayOf } from './schedule-week'

export interface WeekSoFar {
  /** Earlier shifts of the same week, oldest first: the venue day each started and its paid hours. */
  before: Array<{ day: string; hours: number }>
  /** The weekly hours agreed with the person, when on file (staff_members.custom_fields.hr.week_hours). */
  agreed: number | null
  part_time: boolean
}
interface Rec { staff_member_id: string | null; clock_in: string; clock_out: string | null; hours_worked?: number | null; break_minutes?: number | null; break_type?: string | null }

/** Paid hours of a finished record: what is stored, else the clock less an unpaid break. */
export const paidHoursOf = (r: Rec) => (r.hours_worked != null && Number(r.hours_worked) > 0 ? Number(r.hours_worked) : Math.max(0, (Date.parse(r.clock_out!) - Date.parse(r.clock_in)) / 3_600_000 - (r.break_type === 'paid' ? 0 : Number(r.break_minutes) || 0) / 60))

export function weekSoFar<T extends Rec>(records: T[], timezone: string | null, who: (staffId: string) => { employment_type: string | null; week_hours?: number | null } | null | undefined): Map<T, WeekSoFar> {
  const out = new Map<T, WeekSoFar>(), weeks = new Map<string, Array<{ day: string; hours: number }>>()
  for (const r of records.filter(x => x.staff_member_id && x.clock_out).sort((a, b) => Date.parse(a.clock_in) - Date.parse(b.clock_in))) {
    const day = localWallClock(r.clock_in, timezone).slice(0, 10), key = r.staff_member_id + mondayOf(day), before = weeks.get(key) ?? [], p = who(r.staff_member_id!)
    out.set(r, { before: [...before], agreed: Number(p?.week_hours) > 0 ? Number(p!.week_hours) : null, part_time: p?.employment_type === 'part_time' })
    weeks.set(key, [...before, { day, hours: paidHoursOf(r) }])
  }
  return out
}

/** A rostered shift, as far as the week's hours go. */
export interface WeekShift { id: string; staff_member_id: string; start_time: string; end_time: string; break_minutes?: number | null; absent?: unknown }
/**
 * TEAM-7 — the same question for a roster: what this person is down for earlier in the week than this shift. `all` is everything known for the
 * week, the shift itself or an older copy of it included. A shift someone is marked absent from is not worked, so it does not count.
 * It goes through weekSoFar, the pay run's own count, so the roster and the pay run cannot disagree about when overtime starts.
 */
export function weekBefore(s: WeekShift, all: WeekShift[], timezone: string | null, who: { employment_type: string | null; week_hours?: number | null } | null | undefined): WeekSoFar | null {
  if (!s.staff_member_id || s.absent) return null
  const rec = (x: WeekShift) => ({ staff_member_id: x.staff_member_id, clock_in: x.start_time, clock_out: x.end_time, break_minutes: x.break_minutes }), mine = rec(s)
  return weekSoFar([...all.filter(x => x.staff_member_id === s.staff_member_id && x.id !== s.id && !x.absent).map(rec), mine], timezone, () => who).get(mine) ?? null
}
