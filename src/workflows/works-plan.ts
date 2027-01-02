import { getStepMetadata } from 'workflow'
import { loadPlan, type SavedPlan, type StepRow } from '@/lib/aria/works/persist'
import { isAriasToDo, onlyReads, runPlanStep } from '@/lib/aria/works/run'
import { finishPlan } from '@/lib/aria/works/finish'
import { begin } from './begin'

/**
 * M24 — an approved plan, carried out step by step by the durable engine. Started only by startPlan() (src/lib/aria/works/start-plan.ts), after the
 * plan has been claimed.
 *
 * The runner is the same one (`runPlanStep`), and it still decides for itself whether a step is Aria's to do. This file only decides what may be
 * tried again: looking something up, yes; changing something, never. The rows say what happened, so nothing about the business is returned here,
 * where it would be kept in the engine's own records.
 */
export async function worksPlanWorkflow(planId: string, businessId: string, userId: string): Promise<{ steps: number; closed: boolean }> {
  'use workflow'
  await begin()
  let steps: Array<{ index: number; reads: boolean }> = []
  try {
    steps = await stepsToDo(planId, businessId)
    for (const s of steps) {
      // One step going wrong leaves the others alone, as it always has. Its own row says what became of it.
      try { await (s.reads ? lookUp(planId, businessId, userId, s.index) : change(planId, businessId, userId, s.index)) } catch { /* on the row */ }
    }
  } catch { /* the steps could not even be read: the report says nothing was attempted */ }
  return { steps: steps.length, closed: await closePlan(planId, businessId) }
}

/** A plan that is no longer running is over, or was never claimed. Either way nothing more may be done to it. */
async function running(planId: string, businessId: string): Promise<SavedPlan | null> {
  const saved = await loadPlan(planId, businessId)
  return saved?.plan.status === 'running' ? saved : null
}

async function stepsToDo(planId: string, businessId: string): Promise<Array<{ index: number; reads: boolean }>> {
  'use step'
  const saved = await running(planId, businessId)
  return (saved?.steps ?? []).filter(isAriasToDo).map(s => ({ index: s.step_index, reads: onlyReads(s) }))
}
stepsToDo.maxRetries = 4

async function stepRow(planId: string, businessId: string, index: number): Promise<StepRow | null> {
  return (await running(planId, businessId))?.steps.find(s => s.step_index === index) ?? null
}

async function lookUp(planId: string, businessId: string, userId: string, index: number): Promise<string> {
  'use step'
  const { attempt, maxAttempts } = getStepMetadata()
  const step = await stepRow(planId, businessId, index)
  return step ? (await runPlanStep(step, businessId, userId, attempt < maxAttempts)).result : 'gone'
}
lookUp.maxRetries = 2

/** Never tried again: if it stops half way, nobody knows whether it went through, and the row already says so. */
async function change(planId: string, businessId: string, userId: string, index: number): Promise<string> {
  'use step'
  const step = await stepRow(planId, businessId, index)
  return step ? (await runPlanStep(step, businessId, userId)).result : 'gone'
}
change.maxRetries = 0

async function closePlan(planId: string, businessId: string): Promise<boolean> {
  'use step'
  const r = await finishPlan(planId, businessId)
  if (r.ok) return true
  // Already reported is fine. A report that could not be written is worth another go: without it the plan would say "running" for ever.
  if ((await running(planId, businessId)) !== null) throw new Error(r.reason)
  return false
}
closePlan.maxRetries = 6
