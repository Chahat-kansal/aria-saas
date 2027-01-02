import { supabaseAdmin } from '@/lib/supabase-admin'
import { stepPrint } from '@/lib/decisions/exact'
import { executeAction } from '@/lib/aria/ask/action-executor'
import { isProposeOnly, type PlannedAction, type ActionType } from '@/lib/aria/ask/action-planner'
import { getRevenueSnapshot, getRevenueForRange, getRevenueComparison } from '@/lib/aria/revenue-snapshot'
import { detectLosses } from '@/lib/aria/radar/loss-detector'
import { businessToday } from '@/lib/date-au'
import { CAPABILITIES, findCapability, missingArgs } from './capabilities'
import { canRun, whyNotRunnable } from './approve'
import { isUnderWay } from './plan-shape'
import { loadPlan, PLAN_COLUMNS, type PlanRow, type SavedPlan, type StepRow } from './persist'

/**
 * M11B PHASE 3 — EXECUTE, ONE STEP AT A TIME.
 *
 * ── A PLAN IS NOT A TRANSACTION ────────────────────────────────────────────────────────────────
 * Step 3 failing leaves steps 1 and 2 done. There is no rollback of the run, because unwinding a
 * price change because a later stock count failed would be a second unrequested action. What the
 * run guarantees instead is that **the record says exactly what state things are in** — every step
 * carries its own outcome, and the report is generated from those rows rather than from a summary
 * kept alongside them.
 *
 * ── IDEMPOTENCY IS THE PLAN-LEVEL CLAIM ────────────────────────────────────────────────────────
 * `.update({status:'running'}).eq('id',…).eq('status','approved').select()` — only one caller can
 * move a plan from approved to running, so a double-click, a retry or two tabs cannot both start
 * it. The second gets no row and is told the plan is already running. There is **no preceding
 * SELECT**: the status re-check rides the UPDATE.
 *
 * ── WHAT ACTUALLY RUNS ─────────────────────────────────────────────────────────────────────────
 * Only steps whose capability is gated `auto` in the registry. Money, sending and authorisation
 * steps are **skipped and left pending**, with a note saying they are waiting for the owner — the
 * decision table's rule, and the reason `requires_stepup` is on those rows.
 */

export interface StepOutcome {
  step_index: number
  title: string
  capability: string | null
  /** ran = it happened · skipped = gated, still waiting for the owner · failed = it was tried and did not work */
  result: 'ran' | 'skipped' | 'failed'
  note: string
  data: Record<string, unknown>
}

export type RunResult =
  | { ok: true; plan: PlanRow; outcomes: StepOutcome[] }
  | { ok: false; reason: string }

/** A read step's answer, recorded so the report can cite what it read rather than assert it. */
async function runRead(capability: string, businessId: string, payload: Record<string, unknown>): Promise<{ note: string; data: Record<string, unknown> }> {
  switch (capability) {
    case 'read_revenue_day': {
      const date = typeof payload.date === 'string' ? payload.date : businessToday()
      const snap = await getRevenueSnapshot(businessId, date)
      return {
        note: 'Read takings for ' + date + ': A$' + (Number(snap.revenue) || 0).toFixed(2) + ' across ' + snap.transaction_count + ' sales.',
        data: { source: 'pos_sales', date, revenue: snap.revenue, transaction_count: snap.transaction_count, provenance: snap.provenance },
      }
    }
    case 'read_revenue_range': {
      const start = String(payload.start ?? payload.start_date ?? '')
      const end = String(payload.end ?? payload.end_date ?? '')
      if (!start || !end) return { note: 'Could not read a range — no start and end date were given.', data: { missing: ['start', 'end'] } }
      const snap = await getRevenueForRange(businessId, start, end)
      return {
        note: 'Read takings for ' + start + ' to ' + end + ': A$' + (Number(snap.revenue) || 0).toFixed(2) + '.',
        data: { source: 'pos_sales', start, end, revenue: snap.revenue, transaction_count: snap.transaction_count },
      }
    }
    case 'read_revenue_comparison': {
      const cur = payload.current as { start?: string; end?: string } | undefined
      const prior = payload.prior as { start?: string; end?: string } | undefined
      if (!cur?.start || !cur?.end || !prior?.start || !prior?.end) {
        return { note: 'Could not compare — the two periods were not both given.', data: { missing: ['current', 'prior'] } }
      }
      const out = await getRevenueComparison(businessId, { start: cur.start, end: cur.end }, { start: prior.start, end: prior.end })
      return { note: 'Compared ' + cur.start + '–' + cur.end + ' against ' + prior.start + '–' + prior.end + '.', data: { source: 'pos_sales', result: out as unknown as Record<string, unknown> } }
    }
    case 'read_loss_signals': {
      const signals = await detectLosses(businessId)
      return {
        note: 'Looked for where money is leaking: ' + signals.length + ' signal' + (signals.length === 1 ? '' : 's') + ' found.',
        // The titles only — never the estimated dollar figures, which are the detector's own
        // estimates and would read as measured if they landed in a report unlabelled.
        data: { source: 'loss-detector', count: signals.length, titles: signals.map(s => s.title) },
      }
    }
    default:
      return { note: 'No reader for ' + capability + '.', data: {} }
  }
}

/** Turn a stored step row back into the shape `executeAction` expects. */
function toPlannedAction(step: StepRow, capability: ActionType): PlannedAction {
  const payload = { ...(step.action_data ?? {}) } as Record<string, unknown>
  // Not arguments — the registry's own bookkeeping, and executors reject unknown keys' effects.
  delete payload.capability
  delete payload.gate
  return {
    type: capability,
    title: step.title ?? '',
    description: step.description ?? '',
    preview: [],
    affected_count: 0,
    payload,
    estimated_impact: '',
    reversible: CAPABILITIES[capability].reversible,
    risk: 'low',
    requires_confirmation: true,
  }
}

/**
 * THE CLAIM: approved → running. The one gate between a plan and its steps, whoever carries them out afterwards: this request, or the durable
 * engine (M24, start-plan.ts). Every answer it gives is the one it has always given.
 */
export async function claimPlan(planId: string, businessId: string): Promise<{ ok: true; loaded: SavedPlan; claimed: PlanRow } | { ok: false; reason: string }> {
  const loaded = await loadPlan(planId, businessId)
  if (!loaded) return { ok: false, reason: 'Plan not found.' }

  if (!canRun(loaded.plan)) {
    return { ok: false, reason: whyNotRunnable(loaded.plan) ?? 'This plan cannot run.' }
  }

  // THE CLAIM. Only one caller moves approved → running.
  const { data: claimed, error: claimErr } = await supabaseAdmin
    .from('aria_plans')
    .update({ status: 'running' })
    .eq('id', planId).eq('business_id', businessId).eq('status', 'approved')
    .select(PLAN_COLUMNS)
    .maybeSingle()

  if (claimErr) {
    console.error('[works/run] claim failed:', claimErr.message)
    return { ok: false, reason: 'Could not start the plan: ' + claimErr.message }
  }
  // Somebody else got there first. NOT an error, and emphatically not a second run.
  if (!claimed) return { ok: false, reason: 'This plan is already running.' }

  return { ok: true, loaded, claimed: claimed as unknown as PlanRow }
}

/**
 * Run an approved plan's safe steps, in order, here and now.
 *
 * Returns the outcomes; **writing the report is phase 4's job**, so this never sets `reported` and
 * never claims the plan finished well. A plan whose every step failed still ends here with an
 * accurate list, and that list is what the report is generated from.
 */
export async function runPlan(planId: string, businessId: string, userId: string): Promise<RunResult> {
  const claim = await claimPlan(planId, businessId)
  if (!claim.ok) return claim
  const outcomes = await runSteps(claim.loaded, businessId, userId)
  const after = await loadPlan(planId, businessId)
  return { ok: true, plan: after?.plan ?? claim.claimed, outcomes }
}

/** The steps of a plan that has been claimed. */
export async function runSteps(loaded: SavedPlan, businessId: string, userId: string): Promise<StepOutcome[]> {
  const outcomes: StepOutcome[] = []
  for (const step of loaded.steps) {
    outcomes.push(await runPlanStep(step, businessId, userId))
  }
  return outcomes
}

/**
 * Why a step is not Aria's to carry out, or null if it is. The one rule on which steps wait for a person: the runner obeys it, and what the owner
 * reads about a step that was left (outcomesFromRows) comes from the same place.
 */
function whyLeft(step: Pick<StepRow, 'action_type'>): Pick<StepOutcome, 'note' | 'data'> | null {
  const cap = findCapability(step.action_type)
  if (!cap) {
    return { note: 'Aria has no way to do this one — it needs a person.', data: {} }
  }
  if (cap.gate !== 'auto') {
    // The decision table, enforced at execution as well as at planning: money, sending and
    // authorisation are proposed and never carried out here. The row stays pending with its
    // requires_stepup, waiting for the existing approve path.
    return {
      note: 'Left for you — ' + (cap.gate_reason ?? 'it needs a person') + '. Nothing was done to it.',
      data: { gate: cap.gate, gate_reason: cap.gate_reason ?? null },
    }
  }
  if (cap.kind !== 'read' && isProposeOnly({ type: cap.id })) {
    // FIX-SWEEP-A P5 — the shared propose-only set, checked here as well as by `cap.gate` above:
    // if the capability table ever marks one of these 'auto', it is still never executed by Works.
    // Same outcome as the gate branch — skipped, the row left pending for the approve path.
    return {
      note: 'Left for you — this change needs your review first. Nothing was done to it.',
      data: { gate: 'propose_only', gate_reason: 'propose_only_action_type' },
    }
  }
  return null
}

/** Only looks things up, so doing it twice changes nothing. Every other step is done once or not at all. */
export function onlyReads(step: Pick<StepRow, 'action_type'>): boolean {
  return findCapability(step.action_type)?.kind === 'read'
}

/** The steps Aria carries out itself. The rest never reach the engine. */
export function isAriasToDo(step: Pick<StepRow, 'action_type'>): boolean {
  return whyLeft(step) === null
}

/**
 * One step: check it is ours to do, check it was told what to act on, claim it, do it, write down what happened.
 *
 * `tryAgain` is set by the durable engine when it has another go left. Only a step that just reads uses it: its error is then thrown instead of
 * being recorded as the outcome, so the engine can come back to it.
 */
export async function runPlanStep(step: StepRow, businessId: string, userId: string, tryAgain = false): Promise<StepOutcome> {
  const base = { step_index: step.step_index, title: step.title ?? '', capability: step.action_type }

  const cap = findCapability(step.action_type)
  const left = whyLeft(step)
  if (!cap || left) return { ...base, result: 'skipped', note: left?.note ?? '', data: left?.data ?? {} }

  // ⚠️ ARGUMENTS ARE CHECKED BEFORE THE EXECUTOR IS CALLED, AND THIS IS A MEASURED DEFENCE.
  // This phase's own live proof ran `adjust_stock` with an EMPTY payload expecting it to refuse.
  // It did not: with no product named it took the first ten products of the business and reported
  // "Done — 10 changes". The executor's mass backstop did not fire because ten is under its
  // threshold of twenty. A step that was not told what to act on now FAILS here, before anything
  // is touched.
  const missing = missingArgs(cap, (step.action_data ?? {}) as Record<string, unknown>)
  if (missing.length > 0) {
    const note = 'Could not run this step — it was not told ' + missing.join(', ') + '. Nothing was changed.'
    await recordStepOutcome(step.id, businessId, 'failed', note, { missing })
    return { ...base, result: 'failed', note, data: { missing } }
  }

  try {
    if (cap.kind === 'read') {
      const { note, data } = await runRead(cap.id, businessId, (step.action_data ?? {}) as Record<string, unknown>)
      await recordStepOutcome(step.id, businessId, 'ran', note, data)
      return { ...base, result: 'ran', note, data }
    }

    const claimed = await claimStep(step.id, businessId)
    // S5-2 — what is about to be done, read as it is claimed, against the print kept when the owner said yes.
    const agreed = step.outcome_data?.shown
    if (claimed && typeof agreed === 'string' && (agreed !== stepPrint(step) || (claimed.action_type !== undefined && agreed !== stepPrint(claimed)))) {
      const note = 'This step changed after you said yes, so it was not done. Nothing was changed. It now says: "' + (claimed.title ?? step.title ?? '') + '". Ask for it again if that is what you want.'
      await recordStepOutcome(step.id, businessId, 'failed', note, { changed: true })
      return { ...base, result: 'failed', note, data: { changed: true } }
    }
    if (!claimed) {
      return { ...base, result: 'skipped', note: 'This step had already been started or settled, so it was not done again.', data: { already: true } }
    }
    const res = await executeAction(toPlannedAction(step, cap.id as ActionType), businessId, userId, undefined, step.title ?? undefined, 'owner')
    const data: Record<string, unknown> = {
      ok: res.ok, affected_count: res.affected_count, failed_count: res.failed_count ?? null,
      action_log_id: res.action_log_id ?? null, rollback_available: res.rollback_available,
    }
    if (res.ok) {
      const note = 'Done — ' + res.affected_count + ' change' + (res.affected_count === 1 ? '' : 's') + '.'
      await recordStepOutcome(step.id, businessId, 'ran', note, data)
      return { ...base, result: 'ran', note, data }
    }
    // The executor's own sentence, never a generic one — it says which backstop refused, or
    // which argument was missing, and that is what the owner needs.
    const note = res.error ?? 'It did not go through.'
    await recordStepOutcome(step.id, businessId, 'failed', note, data)
    return { ...base, result: 'failed', note, data }
  } catch (e) {
    if (cap.kind === 'read' && tryAgain) throw e
    const note = 'It did not go through: ' + (e as Error).message
    await recordStepOutcome(step.id, businessId, 'failed', note, { threw: true })
    return { ...base, result: 'failed', note, data: { threw: true } }
  }
}

/**
 * M24 — A STEP THAT CHANGES SOMETHING IS CLAIMED ON ITS ROW BEFORE IT IS DONE.
 *
 * The plan's claim keeps two REQUESTS apart. It cannot keep apart two deliveries of the same step inside one run, and a queue that delivers at
 * least once will one day deliver twice. So the row itself says "started", in the UPDATE that checks nobody said it before.
 *
 * What it writes is also the truth if nothing more is ever heard: a process killed half way leaves a row that says so, instead of one that looks
 * untouched and invites a second go. The outcome is written over it a moment later.
 */
const NOT_HEARD_BACK = 'Aria started this step and did not hear back, so it may or may not have gone through. Check before doing it again.'

async function claimStep(stepId: string, businessId: string): Promise<Partial<StepRow> | null> {
  const { data, error } = await supabaseAdmin
    .from('aria_autopilot_actions')
    .update({ outcome_note: NOT_HEARD_BACK, outcome_data: { started: true }, resolved_at: new Date().toISOString() })
    .eq('id', stepId).eq('business_id', businessId).eq('status', 'pending').is('resolved_at', null)
    .select('id, title, action_type, action_data')
  if (error) throw new Error('the step could not be claimed, so it was not done (' + error.message + ')')
  return (data ?? []).length === 1 ? data![0] as unknown as Partial<StepRow> : null
}

/**
 * What happened to each step, read back from the rows: for a plan the engine carried out, where there is no list in memory. The same three states
 * and the same sentences as runPlanStep. A step that has not been reached, or is being done now, is left out while the plan runs.
 */
export function outcomesFromRows(saved: SavedPlan): StepOutcome[] {
  const running = saved.plan.status === 'running'
  return saved.steps.flatMap((step): StepOutcome[] => {
    const base = { step_index: step.step_index, title: step.title ?? '', capability: step.action_type, data: step.outcome_data ?? {} }
    if (step.status === 'executed') return [{ ...base, result: 'ran', note: step.outcome_note ?? 'Done.' }]
    const left = whyLeft(step)
    if (left) return [{ ...base, ...left, result: 'skipped' }]
    if (running && (isUnderWay(step) || !step.resolved_at)) return []
    if (step.resolved_at && step.outcome_note) return [{ ...base, result: 'failed', note: step.outcome_note }]
    return [{ ...base, result: 'skipped', note: 'Aria did not get to this step. Nothing was done.' }]
  })
}

/**
 * Record what happened to one step.
 *
 * ⚠️ A FAILED STEP KEEPS `status = 'pending'`, DELIBERATELY, AND THIS IS A PARK.
 * `aria_autopilot_actions_status_check` allows exactly
 * `pending | approved | rejected | executed | dismissed | expired | superseded`. **There is no
 * `failed`.** Writing one would be TS-DEFECT-1 all over again — three writers already use a status
 * the CHECK rejects and have been failing silently. Of the values that exist:
 *   · `executed` would claim it ran, which is the lie this sprint exists to avoid;
 *   · `rejected` and `dismissed` both say the OWNER decided against it, which is not what happened.
 * So a failed step stays `pending` — which is true: it has not happened and still needs someone —
 * and the failure itself is recorded in `outcome_note` and `outcome_data`, where the report reads
 * it. Adding a `failed` value to the CHECK is DDL and is named in RUN-M11B.md as the founder's.
 */
async function recordStepOutcome(
  stepId: string, businessId: string, result: 'ran' | 'failed', note: string, data: Record<string, unknown>,
): Promise<void> {
  const patch: Record<string, unknown> = {
    outcome_note: note,
    outcome_data: data,
    resolved_at: new Date().toISOString(),
  }
  // Only a step that actually ran becomes 'executed'. See the note above.
  if (result === 'ran') patch.status = 'executed'

  const { error } = await supabaseAdmin
    .from('aria_autopilot_actions')
    .update(patch)
    .eq('id', stepId)
    .eq('business_id', businessId)

  // READ THE ERROR. An unread one here is how a run reports success over steps whose outcome was
  // never written — the shape that gave council-executor.ts zero audit rows against 819.
  if (error) console.error('[works/run] could not record step outcome:', stepId, error.message)
}
