/**
 * FIX-ROUND-3A Phase 4 — "which council session is TODAY's?" in the venue's day (phone audit 2, N6).
 *
 * The bug, proven in council-day.test.ts: runCouncilSession() stamps session_date with the UTC date
 * at run time, and the dispatcher runs at 20:00 UTC — 7 am the NEXT day in a Melbourne summer. The
 * readers then looked for session_date = the UTC date *now*. From 7 am to 11 am AEDT the two UTC
 * dates match and the plan shows; from 11 am AEDT (00:00 UTC) the reader's UTC date rolls over and
 * the page says "Council hasn't run today yet" for the rest of the venue's day. Audit seen at 12:13 pm.
 *
 * Readers now ask "was this session created during the venue's today?" — independent of how the
 * writer keys session_date, so existing rows and the writer's (business_id, session_date) upsert
 * are untouched (changing the writer's key would create a second session on the switch-over day).
 */
import { businessToday, toAESTStart, addDaysYmd } from '@/lib/date-au'

export interface VenueDayRange {
  /** The venue's calendar date, YYYY-MM-DD. */
  venueDate: string
  /** UTC instant the venue's day starts (inclusive). */
  startIso: string
  /** UTC instant the next venue day starts (exclusive). */
  endIso: string
}

export function venueDayRange(tz?: string | null, now: Date = new Date()): VenueDayRange {
  const venueDate = businessToday(tz, now)
  return {
    venueDate,
    startIso: toAESTStart(venueDate, tz),
    endIso: toAESTStart(addDaysYmd(venueDate, 1), tz),
  }
}

/** True when the session was created during the venue's current day. */
export function isVenueToday(createdAt: string | null | undefined, range: VenueDayRange): boolean {
  if (!createdAt) return false
  const t = new Date(createdAt).getTime()
  if (Number.isNaN(t)) return false
  return t >= new Date(range.startIso).getTime() && t < new Date(range.endIso).getTime()
}
