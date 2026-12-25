import type { ShiftEntry } from '@/lib/staff/roster'
import { buildOf, changeAuto, withBuild } from '@/lib/staff/auto-roster-store'
import { draftRosterWeek, RosterDraftError, type DraftOptions, type DraftWeek } from '@/lib/staff/scheduler-load'

/**
 * "Draft with Aria" on the roster grid.
 *
 * ROSTER-ONE — this used to hand the week to a model (8,000 output tokens) and take its dates, hours and
 * people back as JSON. It is now the one code scheduler every generator uses (src/lib/staff/scheduler.ts):
 * same staff, leave, availability, skills, staffing rules and sales, on the venue's clock, with no model
 * call to wait for or to get a date wrong. Shifts come back priced by the award engine.
 */
export async function generateRosterDraft(
  businessId: string,
  weekStart: string,
  outletId: string | null,
  options: Omit<DraftOptions, 'outletId'> = {},
): Promise<{ shifts: ShiftEntry[]; reasoning: string; cost_cents: number; conflicts: string[]; holidays: DraftWeek['holidays']; forecast: Array<{ date: string; day: string; predicted_revenue: number | null; recommended_staff: number }>; gaps: DraftWeek['gaps']; openings: DraftWeek['openings'] }> {
  try {
    const d = await draftRosterWeek(businessId, weekStart, { ...options, outletId })
    // TEAM-5 — what it drafted and what it could not fill, kept beside the week. The draft is good without it, so a failure is only logged.
    if (d.shifts.length) try { await changeAuto(businessId, a => withBuild(a, buildOf(d, 'asked', new Date().toISOString(), null))) } catch (e) { console.error('[rostering-agent] build not recorded:', e instanceof Error ? e.message : String(e)) }
    return { gaps: d.gaps, openings: d.openings, shifts: d.shifts, reasoning: d.reasoning, cost_cents: d.total_cost_cents, conflicts: d.warnings, holidays: d.holidays, forecast: d.days.map(x => ({ date: x.date, day: x.weekday, predicted_revenue: x.predicted_revenue, recommended_staff: x.recommended_staff })) }
  } catch (e) {
    // What the owner can fix (no staff, a week that is over) comes back as words; anything else is a real failure.
    if (e instanceof RosterDraftError) return { shifts: [], reasoning: e.message, cost_cents: 0, conflicts: [], holidays: [], forecast: [], gaps: [], openings: [] }
    throw e
  }
}
