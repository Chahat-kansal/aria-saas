/**
 * TEAM-1 — can this person work this shift? One answer, used for open shifts, swaps and "fill the gap", so a shift is never
 * offered to someone on leave, already working, or without a night's rest. Every reason is a sentence for a person to read.
 *
 * Not an award-compliance statement: it does not know minors' hours, split shifts or agreements.
 * Pure and client-safe.
 */
import type { ShiftEntry } from './roster'
import { clashesWithAvailability, unavailableWindow, type AvailabilityRow } from './roster-shape'

export const REST_HOURS = 10

export interface FreeCheck {
  shifts: Array<Pick<ShiftEntry, 'id' | 'staff_member_id' | 'start_time' | 'end_time'>>
  leave: Array<{ staff_id: string; start_date: string; end_date: string; status: string }>
  unavailable: AvailabilityRow[]
  /** TEAM-3 — hours off between shifts the award asks for (award-rules.ts). Omitted = REST_HOURS. */
  rest_hours?: number | null
}
const ms = (naive: string) => Date.parse(naive.slice(0, 16) + ':00Z')

/** null = free. `ignore` holds shift ids being given away in the same move (a swap). */
export function whyNotFree(staffId: string, start: string, end: string, c: FreeCheck, ignore: string[] = []): string | null {
  const day = start.slice(0, 10), lastDay = end.slice(0, 10)
  const away = c.leave.find(l => l.staff_id === staffId && l.start_date <= lastDay && l.end_date >= day)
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
  return null
}
