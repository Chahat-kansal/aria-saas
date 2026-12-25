export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { ownerRoute } from '@/lib/staff/team-actor'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { approvePayrollRunOnce } from '@/lib/staff/approve-payroll-run'

async function _GET(_req: Request, { params }: { params: { id: string } }) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid, db: supabase } = g

  const [runQ, linesQ] = await Promise.all([
    supabase.from('payroll_runs').select('*').eq('id', params.id).eq('business_id', bid).maybeSingle(),
    supabase.from('payroll_line_items').select('*').eq('payroll_run_id', params.id).order('gross_pay_cents', { ascending: false }),
  ])

  if (!runQ.data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ run: runQ.data, lines: linesQ.data ?? [] })
}

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { user, bid, db: supabase } = g

  const { data: run, error: runErr } = await supabase.from('payroll_runs')
    .select('status, line_items').eq('id', params.id).eq('business_id', bid).maybeSingle()
  if (runErr) return NextResponse.json({ error: runErr.message }, { status: 500 })
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (run.status === 'approved') return NextResponse.json({ error: 'Already approved' }, { status: 409 })

  // LIVE-REPAIR-4 B3 follow-up — this route approved without adding YTD, so a run approved here
  // never reached staff YTD (and /approve then refused it). Both routes now go through the same
  // once-only approval, which adds YTD exactly once whichever route is used.
  const now = new Date().toISOString()
  const result = await approvePayrollRunOnce({
    runId: params.id,
    currentStatus: String(run.status),
    lineItems: run.line_items,
    fields: { approved_by: user.id, approved_at: now, updated_at: now },
  })
  if (result.kind === 'already_approved') return NextResponse.json({ error: 'Already approved' }, { status: 409 })
  if (result.kind === 'error') return NextResponse.json({ error: result.message }, { status: result.status ?? 500 })

  // Lock all timesheets included in this run
  // TEAM-7 job 9 — this is a real lock now. payroll_run_id says which approved run paid a timesheet, and every route that
  // changes, removes or adds a timesheet refuses one that has it (payroll-periods.ts lockedWhy). The approval above has already
  // set it from the run's own copy, whichever button was used; this sets it from payroll_line_items too, so the two cannot
  // differ. It used to write approved, approved_by and approved_at again: that locked nothing, and put the pay approver's name
  // over the person who had approved the hours.
  const { data: lines, error: linesErr } = await supabase.from('payroll_line_items')
    .select('timesheet_ids').eq('payroll_run_id', params.id)
  if (linesErr) return NextResponse.json({ error: `Payroll approved, but timesheets were not locked: ${linesErr.message}` }, { status: 500 })
  const allIds = (lines ?? []).flatMap(l => (l.timesheet_ids as string[]) ?? [])
  if (allIds.length > 0) {
    const { error: lockErr } = await supabaseAdmin.from('pos_timesheets')
      .update({ payroll_run_id: params.id })
      .in('id', allIds).eq('business_id', bid)
    if (lockErr) return NextResponse.json({ error: `Payroll approved, but timesheets were not locked: ${lockErr.message}` }, { status: 500 })
  }

  if (result.kind === 'ytd_failed') {
    return NextResponse.json({
      error: `Payroll approved, but YTD figures failed to update for ${result.staffIds.length} staff member(s)`,
      status: 'approved', ytd_failed_staff_ids: result.staffIds,
    }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/payroll/[id]', _GET)
export const PATCH = withErrorCapture('staff/payroll/[id]', _PATCH)
