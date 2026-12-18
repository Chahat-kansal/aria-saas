// WF-PHASE0 — CRON_SECRET-protected trigger for the proof workflow (src/workflows/phase0-ping.ts).
//   POST                 → starts a run, returns { runId }
//   GET ?runId=<id>      → returns { runId, status, returnValue? } so the run can be checked from outside
// No business data, no messages, no LLM. Same auth as every cron route (verifyCronAuth, fail-closed).
import { start, getRun } from 'workflow/api'
import { verifyCronAuth } from '@/lib/auth/cron'
import { phase0Ping } from '@/workflows/phase0-ping'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const run = await start(phase0Ping, [`phase0-${Date.now()}`])
  console.log(`[wf-phase0] started run ${run.runId}`)
  return Response.json({ runId: run.runId })
}

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const runId = new URL(req.url).searchParams.get('runId')
  if (!runId) return Response.json({ error: 'runId required' }, { status: 400 })
  const run = getRun<{ first: unknown; second: unknown }>(runId)
  const status = await run.status
  const returnValue = status === 'completed' ? await run.returnValue : undefined
  return Response.json({ runId, status, returnValue })
}
