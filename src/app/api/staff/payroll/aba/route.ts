export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { abaBusinessAccountProblem, generateABA } from '@/lib/staff/payroll'

export async function GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const runId = new URL(req.url).searchParams.get('run_id')
  if (!runId) return NextResponse.json({ error: 'run_id required' }, { status: 400 })

  const { data: run } = await supabaseAdmin.from('payroll_runs')
    .select('*, businesses(name, abn)')
    .eq('id', runId).maybeSingle()
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Verify the authenticated user owns this business
  const { data: ownership } = await supabase.from('businesses')
    .select('id').eq('id', run.business_id).eq('user_id', user.id).maybeSingle()
  if (!ownership) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // FIX-MONEY-1 P4 — this selected businesses.bank_bsb / bank_account, columns that do not exist:
  // the read errored (unchecked), biz fell back to { name: 'Business' }, and the header was written
  // with the fake account 000-000 / 000000000. No business bank account is stored anywhere yet
  // (PARKED: DDL), so the file is refused with a clear message instead of carrying a fake account.
  const { data: biz, error: bizErr } = await supabaseAdmin.from('businesses')
    .select('name, abn').eq('id', run.business_id).maybeSingle()
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 })
  const business: { name: string; abn?: string; bank_bsb?: string | null; bank_account?: string | null } = {
    name: String(biz?.name ?? 'Business'),
    abn: biz?.abn ? String(biz.abn) : undefined,
    bank_bsb: null,
    bank_account: null,
  }
  const problem = abaBusinessAccountProblem(business)
  if (problem) {
    // Opened in a new tab by the payroll page (window.open), so the message is plain text the owner reads.
    return new Response(problem, { status: 409, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }

  const lines = (run.line_items ?? []) as Parameters<typeof generateABA>[0]
  const aba = generateABA(lines, business, run.period_end)

  const filename = `payroll-${run.period_start}-to-${run.period_end}.aba`

  const { error: stampErr } = await supabaseAdmin.from('payroll_runs')
    .update({ aba_generated_at: new Date().toISOString() }).eq('id', runId)
  if (stampErr) return NextResponse.json({ error: stampErr.message }, { status: 500 })

  return new Response(aba, {
    headers: {
      'Content-Type': 'text/plain',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  })
}
