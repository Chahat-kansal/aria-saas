export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * TEAM-7 — cancel a pay run that has not been approved. Owner only, like approving it (PATCH /api/staff/payroll/[id]).
 * Hours are paid once, so a run that is not approved yet holds its timesheets and keeps them out of any other run. This is
 * how the owner lets go of them to make the run again. The run is kept and marked cancelled; nothing is removed.
 * An approved run cannot be cancelled here: its year-to-date has been added and its files may have gone to the bank.
 */
import { NextResponse } from 'next/server'
import { ownerRoute } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isLiveRun } from '@/lib/staff/payroll-once'

async function _POST(_req: Request, { params }: { params: { id: string } }) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid } = g

  const { data: run, error: runErr } = await supabaseAdmin.from('payroll_runs')
    .select('status').eq('id', params.id).eq('business_id', bid).limit(1).maybeSingle()
  if (runErr) return NextResponse.json({ error: runErr.message }, { status: 500 })
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const status = String((run as { status: string }).status)
  if (status === 'approved') return NextResponse.json({ error: 'This pay run has been approved, so it cannot be cancelled.' }, { status: 409 })
  if (!isLiveRun(status)) return NextResponse.json({ ok: true, status })

  // Only if it still has the status just read: an approval that lands in between wins.
  const { data: done, error } = await supabaseAdmin.from('payroll_runs')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', params.id).eq('business_id', bid).eq('status', status).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!done || done.length === 0) return NextResponse.json({ error: 'This pay run changed while you were cancelling it. Look at it again.' }, { status: 409 })
  return NextResponse.json({ ok: true, status: 'cancelled' })
}

export const POST = withErrorCapture('staff/payroll/[id]/cancel', _POST)
