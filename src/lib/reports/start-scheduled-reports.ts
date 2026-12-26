import { startDurable } from '@/lib/durable/engine'
import { runSendScheduledReports } from '@/lib/reports/send-scheduled-reports'
import { scheduledReportsWorkflow } from '@/workflows/scheduled-reports'

export type ReportsRun =
  | Awaited<ReturnType<typeof runSendScheduledReports>>
  | { ok: true; started: true; duplicate: boolean; run_id: string }

/**
 * M24 — the daily reports, handed to the durable engine. If the engine is not there, they run right here, exactly as before.
 *
 * Named by the hour, so the cron delivered twice is one run, and a person calling the route again later in the day still gets a run of its own.
 * What keeps ONE REPORT from going out twice is not this name but the claim on its row (send-scheduled-reports.ts), whoever is running. That is
 * also why "we could not find out whether the engine has it" may safely run here too.
 */
export async function startScheduledReports(now = new Date()): Promise<ReportsRun> {
  const run = await startDurable(scheduledReportsWorkflow, [], { token: 'scheduled-reports:' + now.toISOString().slice(0, 13), keep: '2 hours' })
  if (run.state === 'started' || run.state === 'duplicate') return { ok: true, started: true, duplicate: run.state === 'duplicate', run_id: run.runId }
  return runSendScheduledReports()
}
