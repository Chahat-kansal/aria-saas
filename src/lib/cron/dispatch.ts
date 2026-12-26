import { NextRequest } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { startDurable } from '@/lib/durable/engine'
import { mayTryAgain } from './job-safety'

// BUGFIX-CRON-1 — cron dispatcher. Vercel Pro caps at 40 cron entries; we had 57. Each distinct schedule-time
// gets ONE registered cron (a dispatcher) that fans out to that time's jobs by IMPORTING + calling each job's
// real GET handler in-process (no HTTP self-call → no auth/timeout/self-invocation issues). The dispatcher
// verifies CRON_SECRET, then forwards the exact Authorization header to each job so every job's own auth passes
// identically. Each job runs in its own try/catch (one failure never aborts the rest). Weekly/monthly jobs are
// day-gated (UTC, matching the original cron dow/dom semantics) so they only fire on their correct day.

export interface CronJob {
  name: string
  // NextRequest param accepts both Request- and NextRequest-typed route handlers (contravariance); the
  // dispatcher constructs a real NextRequest so handlers that read nextUrl work in-process.
  fn: (req: NextRequest) => Promise<Response> | Response
  gate?: (now: Date) => boolean
}

/**
 * M24 PHASE 3 — WHO RUNS THE JOBS.
 *
 * The durable engine, if it is there: one run per dispatcher per hour, one step per job, in the same order. Each job then has a time budget of its
 * own (they used to share 300 seconds, and whatever was last in the list paid for it), a record in the Vercel dashboard, and another go if it is one
 * that may have it (job-safety.ts). Otherwise they run right here, as they always have.
 *
 * The run is named by dispatcher and hour, so a cron that Vercel delivers twice is one run.
 *
 * It is named here by its id and not imported, on purpose: importing it would pull all sixty-nine jobs into each of the twenty-three dispatchers.
 * `/api/cron/durable-check` imports it, which is how the compiler finds it; `job-safety.test.ts` checks the id against the file.
 */
export const CRON_WORKFLOW = { workflowId: 'workflow//./src/workflows/cron-dispatch//cronDispatchWorkflow' }

export async function runDispatcher(req: Request, name: string, jobs: CronJob[]): Promise<Response> {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  const auth = req.headers.get('authorization') ?? ''
  const now = new Date()
  const ran: Array<Record<string, unknown>> = []
  const today = jobs.filter(j => !j.gate || j.gate(now))

  const run = await startDurable<[string, string, string[]]>(
    CRON_WORKFLOW, [name, now.toISOString(), today.map(j => j.name)],
    { token: `cron:${name}:${now.toISOString().slice(0, 13)}`, keep: '2 hours' },
  )
  if (run.state === 'started' || run.state === 'duplicate') {
    return Response.json({ dispatcher: name, at: now.toISOString(), count: today.length, engine: run.state, run_id: run.runId, jobs: today.map(j => j.name) })
  }

  for (const job of jobs) {
    if (job.gate && !job.gate(now)) { ran.push({ job: job.name, skipped: 'not scheduled today' }); continue }
    // The engine may or may not have this hour's run. A job that must not happen twice is left alone: missed once is the smaller harm, and it is said.
    if (run.state === 'unknown' && !mayTryAgain(job.name)) { ran.push({ job: job.name, skipped: 'the durable engine may already have it' }); continue }
    const t0 = Date.now()
    try {
      const res = await job.fn(cronRequest(job.name, auth))
      ran.push({ job: job.name, ok: res.status < 400, status: res.status, ms: Date.now() - t0 })
    } catch (e) {
      // Per-job isolation: a throw is logged and the loop continues to the next job.
      ran.push({ job: job.name, ok: false, error: (e as Error).message, ms: Date.now() - t0 })
    }
  }

  if (run.state === 'unknown') {
    const left = ran.filter(r => r.skipped === 'the durable engine may already have it').map(r => r.job)
    if (left.length) console.error(`[cron-dispatch:${name}] NOT RUN HERE, look for ${run.runId ?? 'its run'} in Vercel → Workflows: ${left.join(', ')}`)
  }
  console.log(`[cron-dispatch:${name}] ` + JSON.stringify({ count: ran.length, ran }))
  return Response.json({ dispatcher: name, at: now.toISOString(), count: ran.length, engine: run.state, ran })
}

/** In-process call with the forwarded cron auth header — the job's own verifyCronAuth passes. */
export function cronRequest(job: string, authorization: string): NextRequest {
  return new NextRequest(`https://cron.internal/api/cron/${job}`, { headers: { authorization } })
}

// Gate helpers — UTC, matching cron dow (0=Sun..6=Sat) / day-of-month, the unit Vercel schedules in.
export const onUTCDay = (dow: number) => (now: Date) => now.getUTCDay() === dow
export const onUTCDate = (date: number) => (now: Date) => now.getUTCDate() === date
