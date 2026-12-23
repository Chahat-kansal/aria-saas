export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { logTeamUse, routeGate } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { buildPayrollRun, savePayrollRun } from '@/lib/staff/payroll'
import { getBid } from '@/lib/auth/get-bid'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — the pay period to run. The handler keeps its own 'period_start and period_end required'.
const PayrollRunBody = z.object({
  period_start: z.string().nullish(),
  period_end: z.string().nullish(),
}).passthrough()

async function _GET(_req: Request) {
  // TEAM-3 — the owner as before, or a staff member the owner has let run pay.
  const g = await routeGate('run_pay')
  if ('denied' in g) return g.denied.status === 400 ? NextResponse.json({ runs: [] }) : g.denied
  const { db: supabase, bid } = g

  const { data } = await supabase.from('payroll_runs')
    .select('id, period_start, period_end, status, total_gross_cents, total_super_cents, total_tax_cents, staff_count, created_at')
    .eq('business_id', bid)
    .order('period_start', { ascending: false })
    .limit(24)

  return NextResponse.json({ runs: data ?? [] })
}

async function _POST(req: Request) {
  // TEAM-3 — the owner as before, or a staff member the owner has let run pay (team-actor.ts).
  const g = await routeGate('run_pay')
  if ('denied' in g) return g.denied
  const { db: supabase, user, bid, actor } = g

  const parsed = await validateOptionalBody(req, PayrollRunBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const periodStart = String(body.period_start ?? '')
  const periodEnd = String(body.period_end ?? '')
  if (!periodStart || !periodEnd) {
    return NextResponse.json({ error: 'period_start and period_end required' }, { status: 400 })
  }

  { const refused = await logTeamUse(actor, 'run_pay', `Started a pay run for ${periodStart} to ${periodEnd}`, { type: 'payroll_runs' }); if (refused) return refused }
  const lines = await buildPayrollRun(bid, periodStart, periodEnd)
  if (!lines.length) {
    return NextResponse.json({ error: 'No approved timesheets found in this period' }, { status: 422 })
  }

  const runId = await savePayrollRun(bid, user.id, periodStart, periodEnd, lines)
  if (!runId) return NextResponse.json({ error: 'Failed to create payroll run' }, { status: 500 })

  return NextResponse.json({ run_id: runId, line_count: lines.length }, { status: 201 })
}

export const GET = withErrorCapture('staff/payroll', _GET)
export const POST = withErrorCapture('staff/payroll', _POST)
