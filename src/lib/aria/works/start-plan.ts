import { startDurable } from '@/lib/durable/engine'
import { worksPlanWorkflow } from '@/workflows/works-plan'
import { claimPlan, outcomesFromRows, runSteps, type StepOutcome } from './run'
import { finishPlan, type FinishResult } from './finish'
import { loadPlan } from './persist'

/**
 * M24 — AN APPROVED PLAN KEEPS GOING AFTER THE PHONE CLOSES.
 *
 * ── WHAT DID NOT MOVE ──────────────────────────────────────────────────────────────────────────
 * Who may approve, which steps wait for a person, and the claim that lets a plan start once. `claimPlan` (run.ts) is still the only way in, it is
 * still taken here in the owner's own request, and it still decides: the engine is only ever handed a plan this request has already won.
 *
 * ── WHAT DID ───────────────────────────────────────────────────────────────────────────────────
 * The steps now run in the engine, each with a time budget of its own, instead of all inside one request that ends at 300 seconds. If the engine
 * does not have the plan, or we cannot tell, they run here as before. That is safe even when we cannot tell, because each step that changes
 * something is claimed on its own row.
 */
export type StartedPlan =
  | { ok: false; reason: string }
  /** It is over: every step has its outcome and the report is written (or we say why not). */
  | { ok: true; finished: true; outcomes: StepOutcome[]; report: FinishResult }
  /** The engine is still on it. Whoever asked can go. */
  | { ok: true; finished: false; outcomes: StepOutcome[]; run_id: string }

const pause = (ms: number) => new Promise(r => setTimeout(r, ms))

/** `waitMs`: how long to stay for the result. Most plans are a few seconds, and the owner is usually still looking. */
export async function startPlan(planId: string, businessId: string, userId: string, waitMs = 20_000): Promise<StartedPlan> {
  const claim = await claimPlan(planId, businessId)
  if (!claim.ok) return claim

  const run = await startDurable(worksPlanWorkflow, [planId, businessId, userId], { token: 'works:' + planId, keep: '7 days' })

  if (run.state === 'unavailable' || run.state === 'unknown') {
    const outcomes = await runSteps(claim.loaded, businessId, userId)
    return { ok: true, finished: true, outcomes, report: await finishPlan(planId, businessId) }
  }

  for (const until = Date.now() + waitMs; ;) {
    // A read that fails is not a plan that failed: the engine has it, so ask again until our time is up.
    const now = await loadPlan(planId, businessId).catch(() => null)
    if (now && now.plan.status !== 'running') {
      const failed = now.steps.some(s => s.status !== 'executed' && s.resolved_at)
      return { ok: true, finished: true, outcomes: outcomesFromRows(now), report: { ok: true, plan: now.plan, report: now.plan.report ?? '', had_failures: failed } }
    }
    if (Date.now() >= until) return { ok: true, finished: false, outcomes: now ? outcomesFromRows(now) : [], run_id: run.runId }
    await pause(1_000)
  }
}
