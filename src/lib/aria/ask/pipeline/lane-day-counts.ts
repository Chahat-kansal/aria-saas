/**
 * FIX-SWEEP-A PHASE 3 — the day-count check for the lanes that ship text without going through the
 * main lane's guard: general, multi_domain, inventory_agent, action_planner, deliverable.
 *
 * ASK-QUALITY-2 P2 wired `reconcileDayCounts()` (the council's Check 7) into the main lane only and
 * listed these five as still uncorrected — "no venue clock in their context". The clock does not
 * need their context: it needs the business's zone, which `resolveBusinessTimezone()` already
 * resolves (cached 10 min, Melbourne for null/invalid — the same fallback every other caller uses).
 *
 * REUSED, NOT RE-IMPLEMENTED: venueClock() → upcoming_dates → reconcileDayCounts(). Deterministic,
 * no model call. It only ever replaces a "N days" next to a named trade date with the computed
 * count; with no facts or no names it returns the text untouched. A clock that cannot be read
 * leaves the text as it was (unknown stays unknown) rather than failing the turn.
 */
import { reconcileDayCounts, type DayCountCorrection } from '@/lib/aria/day-count-check'
import { venueClock } from '@/lib/aria/venue-clock'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'

export async function checkLaneDayCounts(
  lane: string,
  businessId: string,
  text: string,
  at: Date = new Date(),
): Promise<{ text: string; corrections: DayCountCorrection[] }> {
  if (!text) return { text, corrections: [] }
  try {
    const tz = await resolveBusinessTimezone(businessId)
    const out = reconcileDayCounts(text, venueClock(tz, at).upcoming_dates)
    if (out.corrections.length > 0) {
      console.warn(`[aria/ask] ${lane} day-count corrected:`, JSON.stringify(out.corrections), 'business', businessId)
    }
    return out
  } catch (e) {
    console.error(`[aria/ask] ${lane} day-count check skipped:`, (e as Error).message)
    return { text, corrections: [] }
  }
}
