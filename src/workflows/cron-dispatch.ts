import { FatalError, RetryableError } from 'workflow'
import { mayTryAgain } from '@/lib/cron/job-safety'
import { JOB_LOADERS } from '@/lib/cron/job-loaders'
import { begin } from './begin'

/**
 * M24 PHASE 3 — one hour's scheduled jobs, one after the other, each as a step. Started by runDispatcher() (src/lib/cron/dispatch.ts).
 *
 * A job that may be tried again gets two more goes, a minute apart. Every other job is tried once: the engine writes down that it has started before
 * it runs, and a step like that is never run again, not even when the machine died in the middle of it. One job going wrong never stops the next.
 */
interface JobResult { job: string; ok?: boolean; status?: number; ms?: number; error?: string; skipped?: string }

export async function cronDispatchWorkflow(dispatcher: string, scheduledAt: string, jobs: string[]): Promise<{ ran: JobResult[] }> {
  'use workflow'
  await begin()
  const ran: JobResult[] = []
  for (const job of jobs) {
    try { ran.push(await (mayTryAgain(job) ? runAgainIfNeeded(job, scheduledAt) : runOnce(job, scheduledAt))) }
    catch (e) { ran.push({ job, ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) }) }
  }
  await writeItDown(dispatcher, ran)
  return { ran }
}

/**
 * Past this, a job is not started any more: most of these come round again next hour, and two hours' copies of the same job must not overlap. Before
 * M24 anything not started within five minutes was simply lost.
 */
const TOO_LATE_MS = 45 * 60_000

async function run(job: string, scheduledAt: string): Promise<JobResult> {
  const load = JOB_LOADERS[job]
  if (!load) throw new FatalError(`no such job: ${job}`)
  if (Date.now() - Date.parse(scheduledAt) > TOO_LATE_MS) return { job, skipped: 'too late: the next hour has its own run' }
  const t0 = Date.now()
  const [{ GET }, { cronRequest }] = await Promise.all([load(), import('@/lib/cron/dispatch')])
  // The secret is read here and not handed in: what a workflow is given is kept in its record.
  const res = await GET(cronRequest(job, `Bearer ${process.env.CRON_SECRET ?? ''}`) as never)
  return { job, ok: res.status < 400, status: res.status, ms: Date.now() - t0 }
}

async function runOnce(job: string, scheduledAt: string): Promise<JobResult> {
  'use step'
  return run(job, scheduledAt)
}
runOnce.maxRetries = 0

async function runAgainIfNeeded(job: string, scheduledAt: string): Promise<JobResult> {
  'use step'
  try {
    const r = await run(job, scheduledAt)
    if (r.ok === false) throw new Error(`${job} answered ${r.status}`)
    return r
  } catch (e) {
    if (e instanceof FatalError) throw e
    throw new RetryableError(e instanceof Error ? e.message : String(e), { retryAfter: '1m' })
  }
}
runAgainIfNeeded.maxRetries = 2

/** The same line the dispatcher has always logged, so whoever searches the logs for `[cron-dispatch:h20]` still finds it. */
async function writeItDown(dispatcher: string, ran: JobResult[]): Promise<void> {
  'use step'
  console.log(`[cron-dispatch:${dispatcher}] ` + JSON.stringify({ count: ran.length, ran }))
}
