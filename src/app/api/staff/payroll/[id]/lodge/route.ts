export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — send an approved run's STP data to the connected lodging service. With no service connected this does nothing and says so. Owner only. */
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { teamGate } from '@/lib/staff/team-actor'
import { loadRunBundle } from '@/lib/staff/pay-run-load'
import { stpData } from '@/lib/staff/pay-files'
import { lodgeStp } from '@/lib/staff/pay-connect'

async function _POST(_req: Request, { params }: { params: { id: string } }) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const b = await loadRunBundle(g.actor.businessId, params.id)
  if (!b) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (b.run.status !== 'approved') return NextResponse.json({ error: 'Approve the pay run first.' }, { status: 409 })
  if (b.run.stp_lodged_at) return NextResponse.json({ error: 'This pay run has already been sent.' }, { status: 409 })
  const sent = await lodgeStp(stpData(b.run, b.lines, b.employer, b.people), b.run.id)
  if (sent.status === 'not_connected') return NextResponse.json({ error: 'No lodging service is connected. Download the STP data and give it to your accountant or payroll software.', code: 'not_connected' }, { status: 409 })
  if (sent.status === 'failed') return NextResponse.json({ error: `The lodging service did not take it: ${sent.error}` }, { status: 502 })
  const at = new Date().toISOString()
  const { error } = await supabaseAdmin.from('payroll_runs').update({ stp_lodged_at: at, updated_at: at }).eq('id', b.run.id).eq('business_id', g.actor.businessId)
  if (error) return NextResponse.json({ error: `Sent (reference ${sent.reference ?? 'none given'}), but Aria could not record it: ${error.message}` }, { status: 500 })
  return NextResponse.json({ ok: true, lodged_at: at, reference: sent.reference })
}
export const POST = withErrorCapture('staff/payroll/[id]/lodge', _POST)
