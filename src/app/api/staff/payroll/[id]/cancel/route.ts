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
import { isLiveRun, keysOf } from '@/lib/staff/payroll-once'
import { release } from '@/lib/staff/payroll-claim'

async function _POST(_req: Request, { params }: { params: { id: string } }) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid } = g

  const { data: run, error: runErr } = await supabaseAdmin.from('payroll_runs')
    .select('status, period_start, period_end, line_items').eq('id', params.id).eq('business_id', bid).limit(1).maybeSingle()
  if (runErr) return NextResponse.json({ error: runErr.message }, { status: 500 })
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const r = run as { status: string; period_start: string; period_end: string; line_items: unknown }, status = String(r.status)
  // What cancelling lets go of, so the screen can say it: timesheets, days of paid leave, regular allowances and deductions.
  const keys = keysOf(r.line_items, String(r.period_start), String(r.period_end))
  const freed = { timesheets: keys.filter(k => !k.startsWith('leave:') && !k.startsWith('item:')).length, leave_days: keys.filter(k => k.startsWith('leave:')).length, pay_items: new Set(keys.filter(k => k.startsWith('item:')).map(k => k.slice(0, k.lastIndexOf(':')))).size }
  if (status === 'approved') return NextResponse.json({ error: 'This pay run has been approved, so it cannot be cancelled.' }, { status: 409 })
  if (!isLiveRun(status)) return NextResponse.json({ ok: true, status })

  // Only if it still has the status just read: an approval that lands in between wins.
  const { data: done, error } = await supabaseAdmin.from('payroll_runs')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', params.id).eq('business_id', bid).eq('status', status).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!done || done.length === 0) return NextResponse.json({ error: 'This pay run changed while you were cancelling it. Look at it again.' }, { status: 409 })
  // An approval that stopped half-way could have left its marks on. A cancelled run holds nothing.
  for (const t of ['pos_timesheets', 'pay_corrections'] as const) { const why = await release(t, bid, params.id); if (why) return NextResponse.json({ error: `Cancelled, but its hours could not be let go: ${why}` }, { status: 500 }) }
  return NextResponse.json({ ok: true, status: 'cancelled', freed })
}

export const POST = withErrorCapture('staff/payroll/[id]/cancel', _POST)
