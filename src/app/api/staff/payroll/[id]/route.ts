export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getBid } from '@/lib/auth/get-bid'
import { approvePayrollRunOnce } from '@/lib/staff/approve-payroll-run'

async function _GET(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const [runQ, linesQ] = await Promise.all([
    supabase.from('payroll_runs').select('*').eq('id', params.id).eq('business_id', bid).maybeSingle(),
    supabase.from('payroll_line_items').select('*').eq('payroll_run_id', params.id).order('gross_pay_cents', { ascending: false }),
  ])

  if (!runQ.data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ run: runQ.data, lines: linesQ.data ?? [] })
}

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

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
  if (result.kind === 'error') return NextResponse.json({ error: result.message }, { status: 500 })

  // Lock all timesheets included in this run
  const { data: lines, error: linesErr } = await supabase.from('payroll_line_items')
    .select('timesheet_ids').eq('payroll_run_id', params.id)
  if (linesErr) return NextResponse.json({ error: `Payroll approved, but timesheets were not locked: ${linesErr.message}` }, { status: 500 })
  const allIds = (lines ?? []).flatMap(l => (l.timesheet_ids as string[]) ?? [])
  if (allIds.length > 0) {
    const { error: lockErr } = await supabaseAdmin.from('pos_timesheets')
      .update({ status: 'approved', approved: true, approved_by: user.id, approved_at: now })
      .in('id', allIds)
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
