export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { logTeamUse, routeGate } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { buildPayrollRunChecked, savePayrollRunChecked } from '@/lib/staff/payroll'
import { allLeftOutWords, leftOutWords } from '@/lib/staff/payroll-once'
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
  // TEAM-7 — hours are paid once. Timesheets already in another pay run are left out, and the answer says how many and why.
  const { lines, left_out } = await buildPayrollRunChecked(bid, periodStart, periodEnd)
  const leftOut = { left_out_count: left_out.count, left_out: left_out.runs }
  if (!lines.length) {
    // Nothing to pay because it is all in another run already: say that, not "no approved timesheets".
    if (left_out.count) return NextResponse.json({ error: allLeftOutWords(left_out), ...leftOut }, { status: 422 })
    return NextResponse.json({ error: 'No approved timesheets found in this period' }, { status: 422 })
  }

  const notice = leftOutWords(left_out) || null
  const saved = await savePayrollRunChecked(bid, user.id, periodStart, periodEnd, lines, { notes: notice })
  // Looked again at the moment of saving: another run took some of these hours since this one was worked out.
  if ('refused' in saved) return NextResponse.json({ error: saved.refused, left_out_count: saved.clash.count, left_out: saved.clash.runs }, { status: 409 })
  if (!('run_id' in saved)) return NextResponse.json({ error: 'Failed to create payroll run' }, { status: 500 })

  return NextResponse.json({ run_id: saved.run_id, line_count: lines.length, ...leftOut, notice }, { status: 201 })
}

export const GET = withErrorCapture('staff/payroll', _GET)
export const POST = withErrorCapture('staff/payroll', _POST)
