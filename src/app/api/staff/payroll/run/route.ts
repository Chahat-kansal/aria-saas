export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { managerFor } from '@/lib/staff/team-actor'

export async function GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const id = new URL(req.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const { data: run, error } = await supabaseAdmin
    .from('payroll_runs')
    .select('*')
    .eq('id', id)
    .maybeSingle()

  if (error) return NextResponse.json({ error: `The pay run could not be read: ${error.message}` }, { status: 500 })
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Verify ownership
  const { data: biz } = await supabase
    .from('businesses')
    .select('id')
    .eq('id', run.business_id)
    .eq('user_id', user.id)
    .maybeSingle()

  // TEAM-3 — not the owner: a staff member of that business gets in only if the owner has let them run pay.
  if (!biz) {
    const mgr = await managerFor(user.id, 'run_pay')
    if (!mgr || 'denied' in mgr || mgr.actor.businessId !== run.business_id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    // TEAM-7 — they see the pay, not where each person banks: only the owner makes the bank file.
    if (Array.isArray(run.line_items)) run.line_items = (run.line_items as Array<Record<string, unknown>>).map(l => ({ ...l, bank_bsb: null, bank_account: null, bank_account_name: null }))
  }

  return NextResponse.json({ run })
}
