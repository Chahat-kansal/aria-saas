/**
 * TEAM-1 — can this person work this shift? One answer, used for open shifts, swaps and "fill the gap", so a shift is never
 * offered to someone on leave, already working, or without a night's rest. Every reason is a sentence for a person to read.
 *
 * Not an award-compliance statement: it does not know minors' hours, split shifts or agreements.
 * Pure and client-safe.
 */
import type { ShiftEntry } from './roster'
import { offDuring, type Window } from './time-off'
import { clashesWithAvailability, unavailableWindow, type AvailabilityRow } from './roster-shape'

export const REST_HOURS = 10

export interface FreeCheck {
  shifts: Array<Pick<ShiftEntry, 'id' | 'staff_member_id' | 'start_time' | 'end_time'> & { break_minutes?: number }>
  leave: Array<{ staff_id: string; start_date: string; end_date: string; status: string; /** TEAM-5 — the hours, when it is only part of a day. */ part?: Window | null }>
  unavailable: AvailabilityRow[]
  /** TEAM-3 — hours off between shifts the award asks for (award-rules.ts). Omitted = REST_HOURS. */
  rest_hours?: number | null
  /** TEAM-3 — the owner's own stops, only when switched on. The earliest date a person's certificate ran out; the most hours in a Monday-to-Sunday week. */
  lapsed?: Map<string, string>
  max_week_hours?: number | null
  /** People with a must-do course still to finish. */
  untrained?: Map<string, string[]>
}
const ms = (naive: string) => Date.parse(naive.slice(0, 16) + ':00Z')

/** null = free. `ignore` holds shift ids being given away in the same move (a swap). */
export function whyNotFree(staffId: string, start: string, end: string, c: FreeCheck, ignore: string[] = [], brk = 0): string | null {
  const day = start.slice(0, 10)
  const away = c.leave.find(l => l.staff_id === staffId && offDuring(l, start, end))
  if (away?.part) return `${away.status === 'approved' ? 'on leave' : 'has asked for leave'} ${away.part.from} to ${away.part.to}`
  if (away) return away.status === 'approved' ? 'on leave that day' : 'has asked for leave that day'
  const cant = c.unavailable.find(r => r.staff_member_id === staffId && clashesWithAvailability(r, start, end))
  if (cant) { const w = unavailableWindow(cant); return w ? `can't work ${w} that day` : "can't work that day" }
  for (const s of c.shifts) {
    if (s.staff_member_id !== staffId || ignore.includes(s.id)) continue
    if (ms(s.start_time) < ms(end) && ms(s.end_time) > ms(start)) return `already working ${s.start_time.slice(11, 16)}–${s.end_time.slice(11, 16)}`
    const gap = ms(s.start_time) >= ms(end) ? ms(s.start_time) - ms(end) : ms(start) - ms(s.end_time)
    const rest = c.rest_hours && c.rest_hours > 0 ? c.rest_hours : REST_HOURS
    if (gap < rest * 3600_000 && s.start_time.slice(0, 10) !== day) return `would have less than ${rest} hours off between shifts`
  }
  // Colleagues can see this sentence, so it does not say what is missing.
  const out = c.lapsed?.get(staffId)
  if ((out && out < day) || c.untrained?.has(staffId)) return "isn't cleared to work that day"
  if (c.max_week_hours) {
    const back = (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7, monday = ms(day + 'T00:00') - back * 86_400_000, hours = (a: string, b: string, brk = 0) => Math.max(0, (ms(b) - ms(a)) / 3600_000 - brk / 60)
    const others = c.shifts.filter(s => s.staff_member_id === staffId && !ignore.includes(s.id) && ms(s.start_time) >= monday && ms(s.start_time) < monday + 7 * 86_400_000).reduce((t, s) => t + hours(s.start_time, s.end_time, s.break_minutes), 0)
    if (others + hours(start, end, brk) > c.max_week_hours + 1e-9) return `would go past ${c.max_week_hours} hours that week`
  }
  return null
}
