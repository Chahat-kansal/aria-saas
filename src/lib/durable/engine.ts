import { start, getRun } from 'workflow/api'
import { getWorld } from 'workflow/runtime'
import { HookConflictError, WorkflowRunNotFoundError, WorkflowStartError } from 'workflow/errors'

/**
 * M24 — THE ONE WAY A JOB IS HANDED TO THE DURABLE ENGINE (Vercel Workflows).
 *
 * ── WHY `start()` IS NOT CALLED DIRECTLY ───────────────────────────────────────────────────────
 * Every caller has a way of doing the work without the engine: what it did before M24. Falling back to it is only safe if we KNOW the engine
 * will not also do the work a moment later. "start() threw" is not that knowledge, and neither is "start() returned": a run can be accepted by
 * a queue that never delivers it. So this waits until the run's first step has really begun, and if it has not, cancels the run and checks that
 * nothing had begun, before it tells the caller to do the work itself.
 *
 * ── THE FOUR ANSWERS ───────────────────────────────────────────────────────────────────────────
 *   started      the engine has it. Do nothing.
 *   duplicate    this very job (the token) was already handed over. Do nothing.
 *   unavailable  the engine does not have it and never will. Do it the old way.
 *   unknown      we could not find out. Only work that is harmless when done twice may be done now.
 *
 * ── WHAT THE WORKFLOW OWES IN RETURN ───────────────────────────────────────────────────────────
 * Its first step must be `begin()` (src/workflows/begin.ts), which is never retried: the engine does not run such a step's body until its start is
 * written down, and refuses to write one down for a cancelled run. That is what makes "cancelled, and no step began" final.
 */
export type StartOutcome =
  | { state: 'started'; runId: string }
  | { state: 'duplicate'; runId: string }
  | { state: 'unavailable'; reason: string }
  | { state: 'unknown'; reason: string; runId: string | null }

export interface StartOptions {
  /** Names the job, e.g. `cron:h20:2026-12-26T20`. One run per token, however many times it is started. */
  token: string
  /** How long the token stays taken, counted from the start, even after the run has ended. */
  keep: '1 hour' | '2 hours' | '1 day' | '7 days'
  /** How long to wait for the first step to begin before giving up on the engine. */
  waitMs?: number
}

/**
 * Is there an engine to hand work to?
 *
 * On Vercel the SDK finds its managed queue by VERCEL_DEPLOYMENT_ID. Without that variable it silently picks a file-based stand-in, which cannot
 * work on a read-only disk, so its absence means "no engine", not "try it". ARIA_DURABLE=off turns the engine off without a deploy of new code;
 * ARIA_DURABLE=local lets a laptop or a test bench use the file-based one on purpose.
 */
export function engineOff(env: Record<string, string | undefined> = process.env): string | null {
  if (env.ARIA_DURABLE === 'off') return 'it is switched off (ARIA_DURABLE=off)'
  if (env.VERCEL_DEPLOYMENT_ID || env.ARIA_DURABLE === 'local') return null
  return 'this is not a Vercel deployment, or the project does not expose its system environment variables (no VERCEL_DEPLOYMENT_ID)'
}

type Args = Array<string | number | boolean | null | string[]>
type Workflow<A extends Args> = ((...args: A) => Promise<unknown>) | { workflowId: string }

const pause = (ms: number) => new Promise(r => setTimeout(r, ms))
const words = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300)

/** Has any step of this run begun? Reads the engine's own record, never a guess from the run's status. */
async function anyStepBegan(runId: string): Promise<boolean> {
  const world = await getWorld()
  const { data } = await world.steps.list({ runId, resolveData: 'none' })
  return data.length > 0
}

/** Give up on a run for good. True only when it is certain that nothing of it ran or ever will. */
async function calledOff(runId: string): Promise<boolean> {
  try { await getRun(runId).cancel() }
  catch (e) {
    // A run that already ended cannot be cancelled; whether it did anything is in its steps, read below. One that does not exist yet can still appear.
    if (WorkflowRunNotFoundError.is(e)) return false
  }
  const status = await getRun(runId).status
  if (status !== 'cancelled' && status !== 'failed') return false
  return !(await anyStepBegan(runId))
}

export async function startDurable<A extends Args>(workflow: Workflow<A>, args: A, o: StartOptions): Promise<StartOutcome> {
  const said = (r: StartOutcome): StartOutcome => {
    const line = `[durable] ${o.token}: ${r.state}` + ('runId' in r && r.runId ? ` ${r.runId}` : '') + ('reason' in r ? ` — ${r.reason}` : '')
    if (r.state === 'unknown') console.error(line)
    else if (r.state === 'unavailable') console.warn(line + '. Doing the work here instead, as before.')
    else console.log(line)
    return r
  }

  const off = engineOff()
  if (off) return said({ state: 'unavailable', reason: off })

  let runId: string
  try {
    runId = (await start(workflow as (...a: A) => Promise<unknown>, args, { hook: { token: o.token, minRetention: o.keep } })).runId
  } catch (e) {
    if (HookConflictError.is(e)) return said({ state: 'duplicate', runId: e.conflictingRunId ?? 'unnamed' })
    // Anything but a WorkflowStartError was refused before a run existed (docs: start() with a token).
    if (!WorkflowStartError.is(e)) return said({ state: 'unavailable', reason: 'it refused the job: ' + words(e) })
    const lost = 'the start was never confirmed: ' + words(e)
    const off = await calledOff(e.runId).catch(() => false)
    return said(off ? { state: 'unavailable', reason: lost } : { state: 'unknown', reason: lost, runId: e.runId })
  }

  const until = Date.now() + (o.waitMs ?? 20_000)
  let why = 'the job was accepted but nothing picked it up'
  for (;;) {
    try {
      if (await anyStepBegan(runId)) return said({ state: 'started', runId })
      const status = await getRun(runId).status
      if (status === 'failed' || status === 'cancelled') { why = `the run ${status} before its first step`; break }
    } catch (e) { why = 'its record could not be read: ' + words(e) }
    if (Date.now() >= until) break
    await pause(400)
  }
  const gone = await calledOff(runId).catch(() => false)
  return said(gone ? { state: 'unavailable', reason: why } : { state: 'unknown', reason: why, runId })
}
