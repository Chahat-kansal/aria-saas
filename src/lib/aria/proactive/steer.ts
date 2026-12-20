/**
 * PARITY-12 P5 / N7 — STEERING A JOB FROM THE PHONE. Pure: decides what a "change it" does to a job row.
 *
 *   queued                 → amend the prompt in place (the runner has not read it yet)
 *   standing (schedule set, not mid-run) → amend the prompt for every future run
 *   running / needs_input  → restart: this run is cancelled and a new one runs with the change. The deliverable
 *                            runner is one opaque call with no mid-flight input, so a restart is the only HONEST
 *                            way to apply a change — the owner is told it restarted.
 *   done / failed / cancelled (one-off) → refused: ask for a new job instead
 *
 * Every change is kept in spec.steer (who said what, when), so the job shows what the owner asked for.
 */
export type SteerPlan =
  | { mode: 'amend'; prompt: string; spec: Record<string, unknown> }
  | { mode: 'restart'; prompt: string; spec: Record<string, unknown> }
  | { error: string }

export function steerPlan(job: { status: string; schedule: string | null; task_prompt: string; spec: Record<string, unknown> | null }, noteRaw: string, now: Date): SteerPlan {
  const note = noteRaw.replace(/\s+/g, ' ').trim().slice(0, 500)
  if (note.length < 3) return { error: 'Say what to change.' }
  const prior = Array.isArray(job.spec?.steer) ? job.spec!.steer as unknown[] : []
  const spec = { ...(job.spec ?? {}), steer: [...prior, { note, at: now.toISOString() }].slice(-10) }
  const prompt = (job.task_prompt ?? '').trim() + '\n\nChange from the owner: ' + note
  if (job.status === 'queued') return { mode: 'amend', prompt, spec }
  if (job.status === 'running' || job.status === 'needs_input') return { mode: 'restart', prompt, spec: { ...spec, restarted_from_change: true } }
  if (job.schedule) return { mode: 'amend', prompt, spec }
  return { error: 'This job has finished — ask Aria for a new one with the change.' }
}
