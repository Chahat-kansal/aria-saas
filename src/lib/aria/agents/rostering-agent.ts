import type { ShiftEntry } from '@/lib/staff/roster'
import { draftRosterWeek, RosterDraftError, type DraftOptions } from '@/lib/staff/scheduler-load'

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
): Promise<{ shifts: ShiftEntry[]; reasoning: string; cost_cents: number; conflicts: string[] }> {
  try {
    const d = await draftRosterWeek(businessId, weekStart, { ...options, outletId })
    return { shifts: d.shifts, reasoning: d.reasoning, cost_cents: d.total_cost_cents, conflicts: d.warnings }
  } catch (e) {
    // What the owner can fix (no staff, a week that is over) comes back as words; anything else is a real failure.
    if (e instanceof RosterDraftError) return { shifts: [], reasoning: e.message, cost_cents: 0, conflicts: [] }
    throw e
  }
}
