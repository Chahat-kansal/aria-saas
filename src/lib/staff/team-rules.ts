/**
 * TEAM-3 — the owner's own team rules, one document per business (agent_settings, agent_type 'team_rules', through the shared
 * compare-and-swap writer; no new table). Everything is OFF or empty until the owner sets it: nothing here is a default opinion.
 */
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { PRIORITIES, type SchedulePriority } from './cover-rules-words'
export type { SchedulePriority }

export interface LeaveBlackout { id: string; from: string; to: string; reason: string }
export interface TeamRules {
  /** Dates the owner does not want leave taken. A warning on the request, never a refusal. */
  leave_blackouts: LeaveBlackout[]
  /** Clean timesheets inside this many minutes of the rostered shift approve themselves. Off until switched on. */
  timesheet_auto_approve: boolean
  timesheet_tolerance_min: number
  /** Wages as a share of sales the owner is aiming for, 1 to 100. null = no target set. */
  labour_target_pct: number | null
  /** Weekly wage budget per outlet id, in cents. Missing = no budget set. */
  outlet_budget_cents: Record<string, number>
  /** What the auto-built week puts first once the rules are met. 'balanced' is how it has always worked. */
  schedule_priority: SchedulePriority
  /** The owner's own hard stops, on publishing and on staff swaps and open shifts. All off until switched on. */
  block_lapsed: boolean
  block_rest: boolean
  block_over_38: boolean
  /** A must-do course they were given and have not finished. */
  block_training: boolean
  /** Swaps and offers both people agree to go through without the owner, up to this much extra in wages. Off until switched on. */
  swap_auto: boolean
  swap_auto_max_cents: number
  /** Buzz the owner's phone when someone rostered has not clocked in. Off until switched on. */
  tell_owner_late: boolean
}

const YMD = /^\d{4}-\d{2}-\d{2}$/
export const EMPTY_TEAM_RULES: TeamRules = { leave_blackouts: [], timesheet_auto_approve: false, timesheet_tolerance_min: 0, labour_target_pct: null, outlet_budget_cents: {}, schedule_priority: 'balanced', block_lapsed: false, block_rest: false, block_over_38: false, block_training: false, swap_auto: false, swap_auto_max_cents: 0, tell_owner_late: false }

export function normaliseTeamRules(raw: unknown): TeamRules {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const blackouts = (Array.isArray(r.leave_blackouts) ? r.leave_blackouts : []).flatMap(b => {
    const x = (b ?? {}) as Record<string, unknown>, from = String(x.from ?? ''), to = String(x.to ?? '')
    return YMD.test(from) && YMD.test(to) && from <= to ? [{ id: String(x.id ?? from + to), from, to, reason: String(x.reason ?? '').slice(0, 120) }] : []
  })
  const tol = Number(r.timesheet_tolerance_min), pct = Number(r.labour_target_pct)
  const budgets: Record<string, number> = {}
  for (const [k, v] of Object.entries((r.outlet_budget_cents && typeof r.outlet_budget_cents === 'object' ? r.outlet_budget_cents : {}) as Record<string, unknown>)) if (Number(v) > 0) budgets[k] = Math.round(Number(v))
  return {
    leave_blackouts: blackouts.sort((a, b) => a.from.localeCompare(b.from)),
    timesheet_auto_approve: r.timesheet_auto_approve === true,
    timesheet_tolerance_min: Number.isFinite(tol) && tol > 0 ? Math.min(30, Math.round(tol)) : 0,
    labour_target_pct: r.labour_target_pct != null && Number.isFinite(pct) && pct >= 1 && pct <= 100 ? +pct.toFixed(1) : null,
    outlet_budget_cents: budgets,
    schedule_priority: Object.hasOwn(PRIORITIES, String(r.schedule_priority)) ? r.schedule_priority as SchedulePriority : 'balanced',
    block_lapsed: r.block_lapsed === true, block_rest: r.block_rest === true, block_over_38: r.block_over_38 === true, block_training: r.block_training === true,
    tell_owner_late: r.tell_owner_late === true,
    swap_auto: r.swap_auto === true, swap_auto_max_cents: Number(r.swap_auto_max_cents) > 0 ? Math.min(100_000, Math.round(Number(r.swap_auto_max_cents))) : 0,
  }
}

export async function loadTeamRules(businessId: string): Promise<TeamRules> {
  return normaliseTeamRules((await loadDoc(businessId, 'team_rules')).config)
}

/** A key the caller did not send keeps its value. */
export async function saveTeamRules(businessId: string, patch: Partial<TeamRules>): Promise<TeamRules> {
  const { doc } = await mutateDoc<TeamRules>(businessId, 'team_rules', normaliseTeamRules, cur => {
    const next = { ...cur }
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) (next as Record<string, unknown>)[k] = v
    return { doc: normaliseTeamRules(next) }
  })
  return doc
}

export const blackoutsOn = (rules: Pick<TeamRules, 'leave_blackouts'>, from: string, to: string): LeaveBlackout[] => rules.leave_blackouts.filter(b => b.from <= to && b.to >= from)
