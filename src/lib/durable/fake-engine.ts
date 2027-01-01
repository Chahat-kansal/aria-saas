import { HookConflictError, WorkflowRunNotFoundError } from 'workflow/errors'

/**
 * M24 — a stand-in for the durable engine, for tests only (nothing in the app imports it). It keeps the four promises startDurable() is built on,
 * read from the SDK's docs and code (workflow 5.13.2) and seen again against the real local engine on the bench (docs/aria/RUN-M24.md):
 *
 *   one run per token, however often it is started · a run's first step may begin only while the run is alive · a cancelled run stays cancelled ·
 *   cancelling a run the engine has never heard of is an error
 */
export interface FakeRun { id: string; workflow: unknown; args: unknown[]; status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'; steps: number }

export function fakeEngine() {
  const e = {
    runs: [] as FakeRun[],
    tokens: new Map<string, string>(),
    /** What the queue does with a new run. Default: picks it up at once. */
    deliver: ((run: FakeRun) => { e.begin(run) }) as (run: FakeRun) => void,
    /** Thrown by start() instead of (or, with `after`, after) taking the job. */
    startError: null as null | (() => unknown),
    readError: null as null | (() => unknown),
    begin(run: FakeRun): boolean {
      if (run.status !== 'pending' && run.status !== 'running') return false
      run.status = 'running'; run.steps++
      return true
    },
    api: {
      async start(workflow: unknown, args: unknown[], o: { hook: { token: string } }) {
        if (e.startError) throw e.startError()
        const taken = e.tokens.get(o.hook.token)
        if (taken) throw new HookConflictError(o.hook.token, taken, { kind: 'start' } as never)
        const run: FakeRun = { id: 'wrun_' + (e.runs.length + 1), workflow, args, status: 'pending', steps: 0 }
        e.runs.push(run); e.tokens.set(o.hook.token, run.id)
        e.deliver(run)
        return { runId: run.id }
      },
      getRun(id: string) {
        const run = e.runs.find(r => r.id === id)
        return {
          get status() { return e.readError ? Promise.reject(e.readError()) : run ? Promise.resolve(run.status) : Promise.reject(new WorkflowRunNotFoundError(id)) },
          async cancel() {
            if (!run) throw new WorkflowRunNotFoundError(id)
            if (run.status === 'pending' || run.status === 'running') run.status = 'cancelled'
          },
        }
      },
    },
    runtime: {
      async getWorld() {
        return { steps: { async list({ runId }: { runId: string }) {
          if (e.readError) throw e.readError()
          return { data: Array.from({ length: e.runs.find(r => r.id === runId)?.steps ?? 0 }, (_, i) => ({ stepId: 's' + i })) }
        } } }
      },
    },
  }
  return e
}
