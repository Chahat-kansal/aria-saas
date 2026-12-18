/**
 * MB1 PRICED-ROSTER — PHASE 5. OVERTIME-AVOIDED LEDGER HOOK (V20 discipline).
 *
 * When the owner changes a draft AFTER the cost card has been shown and then saves or publishes,
 * record the before/after cost of the roster on aria_autopilot_actions, so MOAT-2 / MB18 can measure
 * it against a holdout later.
 *
 * It is an AUDIT row ("already happened", status 'executed'), not a decision — so it is inserted
 * directly, NOT through createDecision (which would push the owner and emit a false 'proposed'
 * event; see createDecision.ts SCOPE note).
 *
 * NO SAVINGS FIGURE: the row stores both sides and nothing derived. Nothing reads it to the owner
 * until MB18 (holdout) exists, and the title/description carry no dollar figure.
 * GROUNDING-TEETH: an unknown cost is stored as null, never 0.
 */
import type { DraftShift, PricedRoster } from './roster-price'

export interface CostSnapshot {
  cost_cents: number | null
  known_cost_cents: number
  unknown_rate_shifts: number
  overtime_hours: number
  hours: number
  shift_count: number
  labour_pct: number | null
  fingerprint: string
}

export function shiftsFingerprint(shifts: DraftShift[]): string {
  return shifts
    .map(s => [s.staff_member_id, s.start_time.slice(0, 16), s.end_time.slice(0, 16), Number(s.break_minutes) || 0].join('|'))
    .sort()
    .join(';')
}

export function snapshotOf(shifts: DraftShift[], priced: PricedRoster): CostSnapshot {
  return {
    cost_cents: priced.totals.cost_cents,
    known_cost_cents: priced.totals.known_cost_cents,
    unknown_rate_shifts: priced.totals.unknown_rate_shifts,
    overtime_hours: priced.totals.overtime_hours,
    hours: priced.totals.hours,
    shift_count: priced.shifts.length,
    labour_pct: priced.totals.labour_pct,
    fingerprint: shiftsFingerprint(shifts),
  }
}

export interface LedgerRowInput {
  business_id: string
  week_start: string
  shown_at: string
  trigger: 'save' | 'publish'
  before: CostSnapshot
  after: CostSnapshot
  now: string
}

/** The aria_autopilot_actions row, or null when the draft did not change after the card was shown. */
export function buildRosterEditLedgerRow(i: LedgerRowInput): Record<string, unknown> | null {
  if (i.before.fingerprint === i.after.fingerprint) return null
  const strip = ({ fingerprint: _f, ...rest }: CostSnapshot) => rest
  return {
    business_id: i.business_id,
    domain: 'people',
    kind: 'roster_edit_after_price',
    category: 'staff',
    action_type: 'roster_edit_after_price',
    agent_type: 'priced_roster',
    status: 'executed',
    priority: 'routine',
    title: 'Roster changed after the cost card',
    description: 'Week of ' + i.week_start + ': the draft was changed after its cost card was shown, then ' + (i.trigger === 'publish' ? 'published.' : 'saved.'),
    target_date: i.week_start,
    executed_at: i.now,
    created_by: 'owner',
    triggered_by: 'mb1_priced_roster',
    action_data: {
      v20: { before: strip(i.before), after: strip(i.after) },
      week_start: i.week_start,
      card_shown_at: i.shown_at,
      trigger: i.trigger,
      // Deliberately NO delta / saving field: a saving needs a holdout (MB18). Both sides only.
    },
  }
}
