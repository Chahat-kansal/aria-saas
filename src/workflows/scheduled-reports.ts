import { runSendScheduledReports } from '@/lib/reports/send-scheduled-reports'
import { begin } from './begin'

/** M24 — the daily scheduled reports as a durable run. Counts only: what a run returns can be read in the Vercel dashboard. */
export async function scheduledReportsWorkflow(): Promise<{ sent: number; total: number }> {
  'use workflow'
  await begin()
  return sendReports()
}

/** The one implementation (src/lib/reports/send-scheduled-reports.ts). Safe to retry: every report is claimed on its row before anything is sent. */
async function sendReports(): Promise<{ sent: number; total: number }> {
  'use step'
  const r = await runSendScheduledReports()
  return { sent: r.sent, total: r.total ?? 0 }
}
sendReports.maxRetries = 2
