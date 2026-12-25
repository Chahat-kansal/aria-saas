export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — add a team from a spreadsheet: first a look, then the same file again with a yes. No login is made and nobody is messaged. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { todayFor } from '@/lib/staff/onboarding-store'
import { superRateFor } from '@/lib/staff/pay-tax'
import { planImport } from '@/lib/staff/staff-import'
import { teamGate } from '@/lib/staff/team-actor'

const no = (error: string, status = 400) => NextResponse.json({ error }, { status })
async function _POST(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, z.object({ csv: z.string().min(3).max(300_000), confirm: z.boolean() }))
  if ('error' in parsed) return parsed.error
  const bid = g.actor.businessId, { data, error } = await supabaseAdmin.from('staff_members').select('first_name,last_name,personal_email,work_email,mobile,status').eq('business_id', bid).limit(1000)
  if (error) return no(error.message, 500)
  const all = (data ?? []) as Array<{ first_name: string; last_name: string | null; personal_email: string | null; work_email: string | null; mobile: string | null; status: string | null }>
  const plan = planImport(parsed.data.csv, all.flatMap(p => [p.personal_email, p.work_email].map(email => ({ name: `${p.first_name} ${p.last_name ?? ''}`.trim(), email, mobile: p.mobile }))), await todayFor(bid)), add = plan.rows.flatMap(r => (r.person ? [r.person] : []))
  if (!plan.rows.length) return no('No people were found. The first line has to be the column names, such as First name, Last name, Mobile.')
  if (!parsed.data.confirm) return NextResponse.json({ plan })
  if (!add.length) return no('There is nobody new to add.')
  const { checkLimit } = await import('@/lib/billing/enforce-limits'), gate = await checkLimit({ businessId: bid, key: 'staff', current: all.filter(p => p.status === 'active').length + add.length - 1 })
  if (!gate.allowed) return NextResponse.json({ error: gate.reason ?? 'Your plan does not cover that many staff.' }, { status: 403 })
  const logged = await logAuditEvent(supabaseAdmin, { businessId: bid, userId: g.actor.userId, action: 'team.staff_imported', resourceType: 'staff_members', request: req, metadata: { added: add.length } })
  if (logged.error) return no('This could not be recorded, so nobody was added. Try again.', 500)
  // One insert: everyone goes in or nobody does.
  const w = await supabaseAdmin.from('staff_members').insert(add.map(p => ({ business_id: bid, ...p, status: 'active', pay_type: 'hourly', pay_frequency: 'fortnightly', superannuation_rate: superRateFor(undefined), color: '#2D5240' }))).select('id')
  return w.error ? no(w.error.message, 500) : NextResponse.json({ ok: true, added: (w.data ?? []).length })
}
export const POST = withErrorCapture('staff/import', _POST)
