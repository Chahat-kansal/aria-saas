export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60
/** M15 — super on every approved pay run since 1 July 2026 (how much, whose fund, by when, marked as sent or not) and what to keep aside before the next pay. Reads only. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { teamGate } from '@/lib/staff/team-actor'
import { loadSuperBoard } from '@/lib/staff/pay-super-load'
import { PAYDAY_SUPER } from '@/lib/staff/pay-extras'

async function _GET() {
  const g = await teamGate('run_pay')
  if ('denied' in g) return g.denied
  return NextResponse.json({ ...(await loadSuperBoard(g.actor.businessId)), rule: PAYDAY_SUPER })
}
export const GET = withErrorCapture('staff/payroll/super', _GET)
