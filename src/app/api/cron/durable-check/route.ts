export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { getRun } from 'workflow/api'
import { verifyCronAuth } from '@/lib/auth/cron'
import { startDurable } from '@/lib/durable/engine'
import { durableCheckWorkflow } from '@/workflows/durable-check'
// Not used here. The dispatchers start this one by its id, and the workflow compiler only compiles what some route imports (lib/cron/dispatch.ts).
import '@/workflows/cron-dispatch'

/**
 * M24 — "does the durable engine work here?", answered by using it. Not on any schedule: a person calls it after a deploy.
 *
 * It starts a run that touches nothing, starts THE SAME run a second time (which must be refused), and waits for the result.
 */
export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  const token = 'durable-check:' + crypto.randomUUID()
  const first = await startDurable(durableCheckWorkflow, [token], { token, keep: '1 hour' })
  if (first.state !== 'started') return NextResponse.json({ ok: false, first }, { status: 503 })

  const second = await startDurable(durableCheckWorkflow, [token], { token, keep: '1 hour' })
  const result = await Promise.race([
    getRun<{ label: string; at: string }>(first.runId).returnValue.catch((e: Error) => ({ error: e.message })),
    new Promise<null>(r => setTimeout(() => r(null), 25_000)),
  ])
  const ok = second.state === 'duplicate' && !!result && 'at' in result
  return NextResponse.json({ ok, first, second, result, deployment: process.env.VERCEL_DEPLOYMENT_ID ?? null }, { status: ok ? 200 : 503 })
}
