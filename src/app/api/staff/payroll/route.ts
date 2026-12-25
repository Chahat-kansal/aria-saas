export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { logTeamUse, routeGate } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { buildPayrollRunChecked, savePayrollRunChecked } from '@/lib/staff/payroll'
import { allLeftOutWords, anyLeftOut, leftOutWords } from '@/lib/staff/payroll-once'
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
  const { db: supabase, bid, actor } = g

  // TEAM-7 — the owner's pay run list has always read total_net_estimate_cents, approved_at, aba_generated_at and line_items
  // from this answer, and none of them was in it: the opened run showed an empty table and "$NaN" net, and the bank file
  // button could never switch on. They are sent now, with `notes` (what was left out of the run, in words).
  const { data, error } = await supabase.from('payroll_runs')
    .select('id, period_start, period_end, status, total_gross_cents, total_super_cents, total_tax_cents, total_net_estimate_cents, staff_count, created_at, approved_at, aba_generated_at, notes, line_items')
    .eq('business_id', bid)
    .order('period_start', { ascending: false })
    .limit(24)

  // RULE 7 — a list that could not be read used to come back as "no pay runs yet".
  if (error) return NextResponse.json({ error: `Your pay runs could not be read: ${error.message}` }, { status: 500 })

  // A manager the owner has let run pay sees the pay lines, not where each person banks: only the owner makes the bank file.
  // The split by type, with its sentences, is most of the size of a run and this list does not draw it: the run's own page reads it.
  const runs = (data ?? []).map(r => (Array.isArray(r.line_items)
    ? { ...r, line_items: (r.line_items as Array<Record<string, unknown>>).map(({ pay_lines: _split, ...l }) => (actor.kind === 'manager' ? { ...l, bank_bsb: null, bank_account: null, bank_account_name: null } : l)) }
    : r))
  return NextResponse.json({ runs })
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
  const leftOut = { left_out_count: left_out.count, left_out: left_out.runs, left_out_leave_days: left_out.leave_days ?? 0, left_out_pay_items: left_out.pay_items ?? 0 }
  if (!lines.length) {
    // Nothing to pay because it is all in another run already: say that, not "no approved timesheets".
    if (anyLeftOut(left_out)) return NextResponse.json({ error: allLeftOutWords(left_out), ...leftOut }, { status: 422 })
    return NextResponse.json({ error: 'No approved timesheets found in this period' }, { status: 422 })
  }

  const notice = leftOutWords(left_out) || null
  const saved = await savePayrollRunChecked(bid, user.id, periodStart, periodEnd, lines, { notes: notice })
  // Looked again at the moment of saving: another run took some of these hours since this one was worked out.
  if ('refused' in saved) return NextResponse.json({ error: saved.refused, left_out_count: saved.clash.count, left_out: saved.clash.runs, left_out_leave_days: saved.clash.leave_days ?? 0, left_out_pay_items: saved.clash.pay_items ?? 0 }, { status: 409 })
  if (!('run_id' in saved)) return NextResponse.json({ error: 'Failed to create payroll run' }, { status: 500 })

  return NextResponse.json({ run_id: saved.run_id, line_count: lines.length, ...leftOut, notice }, { status: 201 })
}

export const GET = withErrorCapture('staff/payroll', _GET)
export const POST = withErrorCapture('staff/payroll', _POST)
