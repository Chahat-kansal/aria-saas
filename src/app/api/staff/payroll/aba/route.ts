export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { abaBusinessAccountProblem, abaLinesProblem, generateABA, type AbaBusiness } from '@/lib/staff/payroll'
import { bankForFile } from '@/lib/staff/business-bank'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueToday } from '@/lib/staff/schedule-week'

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
  // with the fake account 000-000 / 000000000. TEAM-7 — the account comes from business_bank_details; until
  // ddl-pack/25_business_bank.sql is applied, or the owner has filled it in, the file is refused with a clear message.
  const { data: biz, error: bizErr } = await supabaseAdmin.from('businesses')
    .select('name, abn').eq('id', run.business_id).maybeSingle()
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 })
  const business: AbaBusiness & { name: string } = {
    name: String(biz?.name ?? 'Business'),
    abn: biz?.abn ? String(biz.abn) : undefined,
    ...await bankForFile(String(run.business_id)),
  }
  const lines = (run.line_items ?? []) as Parameters<typeof generateABA>[0]
  // TEAM-7 — a draft or cancelled run has not claimed its hours, so paying from it could pay them twice.
  const problem = ['draft', 'cancelled'].includes(String(run.status)) ? "Can't create the bank file: this pay run is not approved." : abaBusinessAccountProblem(business) ?? abaLinesProblem(lines)
  if (problem) {
    // Opened in a new tab by the payroll page (window.open), so the message is plain text the owner reads.
    return new Response(problem, { status: 409, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }

  // The day the bank is asked to pay: never a day already gone.
  const today = venueToday(await resolveBusinessTimezone(run.business_id)), end = String(run.period_end).slice(0, 10)
  const aba = generateABA(lines, business, end > today ? end : today)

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
