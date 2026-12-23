export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { logTeamUse, managerFor } from '@/lib/staff/team-actor'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { approvePayrollRunOnce } from '@/lib/staff/approve-payroll-run'

// M21 — the payroll run to approve. The handler keeps its own messages.
const ApprovePayrollBody = z.object({
  run_id: z.string().nullish(),
}).passthrough()

export async function POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, ApprovePayrollBody)
  if ('error' in parsed) return parsed.error
  const { run_id } = parsed.data
  if (!run_id) return NextResponse.json({ error: 'run_id required' }, { status: 400 })

  const { data: run, error: runErr } = await supabaseAdmin.from('payroll_runs')
    .select('id, business_id, line_items, status').eq('id', run_id).maybeSingle()
  if (runErr) return NextResponse.json({ error: runErr.message }, { status: 500 })
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Verify the authenticated user owns this business
  const { data: biz } = await supabase.from('businesses')
    .select('id').eq('id', run.business_id).eq('user_id', user.id).maybeSingle()
  // TEAM-3 — not the owner: a staff member of that business gets in only if the owner has let them run pay, and the use is recorded first.
  if (!biz) {
    const mgr = await managerFor(user.id, 'run_pay')
    if (!mgr || 'denied' in mgr || mgr.actor.businessId !== run.business_id) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const refused = await logTeamUse(mgr.actor, 'run_pay', 'Approved a pay run', { type: 'payroll_runs', id: String(run_id) })
    if (refused) return refused
  }

  // LIVE-REPAIR-4 B3 — approval happens ONCE, through the shared compare-and-set in
  // src/lib/staff/approve-payroll-run.ts (also used by PATCH /api/staff/payroll/[id]). Approving
  // an already-approved run used to add its gross/tax/super to every staff member's YTD again.
  const result = await approvePayrollRunOnce({
    runId: run_id,
    currentStatus: String(run.status),
    lineItems: run.line_items,
    // FIX-MONEY-1 P3 — payroll_runs.approved_by is a uuid; this wrote user.email, so Postgres rejected
    // the whole update (22P02) and every approval through this route returned 500. The user id is
    // what the column holds and what PATCH /api/staff/payroll/[id] already writes.
    fields: { approved_by: user.id, approved_at: new Date().toISOString() },
  })
  if (result.kind === 'already_approved') return NextResponse.json({ error: 'Already approved' }, { status: 409 })
  if (result.kind === 'error') return NextResponse.json({ error: result.message }, { status: result.status ?? 500 })
  // The run IS approved at this point; a YTD write that failed is reported, never hidden as success.
  if (result.kind === 'ytd_failed') {
    return NextResponse.json({
      error: `Payroll approved, but YTD figures failed to update for ${result.staffIds.length} staff member(s)`,
      status: 'approved', ytd_failed_staff_ids: result.staffIds,
    }, { status: 500 })
  }

  return NextResponse.json({ ok: true, status: 'approved' })
}
