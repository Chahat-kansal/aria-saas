export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/**
 * TEAM-3 — one person's regular allowances and deductions, their super fund, the guardian's-agreement date for an under-18,
 * and what a final pay would hold as far as Aria can say it. Owner only. A deduction is stored with the date the employee
 * authorised it in writing; without one the pay run does not take it. No pay rate and no tax file number is read or written.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { logAuditEvent } from '@/lib/audit'
import { teamGate } from '@/lib/staff/team-actor'
import { patchHr, readHr } from '@/lib/staff/person-hr'
import { loadLeaveBalances } from '@/lib/staff/leave-balance'
import { accrualPerson, baseRateCents, dayHoursOf, type PersonRow } from '@/lib/staff/leave-accrual-load'
import { finalPayEstimate } from '@/lib/staff/pay-extras'
import { owedByStaff } from '@/lib/staff/early-pay-store'

const Query = z.object({ staff_member_id: z.string() }).passthrough()
const COLS = 'id,first_name,last_name,employment_type,pay_type,pay_rate_cents,pay_per_annum_cents,custom_fields,status,date_of_birth'

async function _GET(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const id = qp.params.get('staff_member_id') ?? '', bid = g.actor.businessId
  const { data, error } = await supabaseAdmin.from('staff_members').select(COLS).eq('id', id).eq('business_id', bid).limit(1).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
  const p = data as PersonRow & { date_of_birth: string | null }, hr = readHr(p.custom_fields)
  const [balances, owed] = await Promise.all([loadLeaveBalances(bid, id), owedByStaff(bid)])
  const annual = balances.find(b => b.leave_type === 'annual')
  return NextResponse.json({
    name: `${p.first_name} ${p.last_name}`.trim(), pay_items: hr.pay_items, super_fund: hr.super_fund, guardian_agreed_on: hr.guardian_agreed_on, date_of_birth_set: !!p.date_of_birth,
    final_pay: finalPayEstimate({ name: p.first_name, annual_days: annual ? annual.remaining_days : null, day_hours: dayHoursOf(accrualPerson(p)), rate_cents: baseRateCents(p), early_pay_owing_cents: (owed.get(id) ?? []).reduce((s, e) => s + e.cents, 0) }),
  })
}

const Item = z.object({
  id: z.string().max(60), kind: z.enum(['allowance', 'deduction']), label: z.string().min(1).max(60), cents: z.number().int().positive().max(10_000_00), per: z.enum(['pay', 'hour']),
  super: z.boolean().optional(), paid_to: z.string().max(80).nullish(), authorised_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(), authorised_by: z.string().max(80).nullish(), withdrawn_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
})
const Body = z.object({
  staff_member_id: z.string(), pay_items: z.array(Item).max(20).optional(),
  super_fund: z.object({ name: z.string().min(1).max(100), usi: z.string().max(30).nullish(), member_number: z.string().max(40).nullish() }).nullable().optional(),
  guardian_agreed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
})
async function _PUT(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const { staff_member_id, ...patch } = parsed.data
  if (patch.pay_items?.some(i => i.kind === 'deduction' && i.per === 'hour')) return NextResponse.json({ error: 'A deduction is a set amount each pay, so the written authorisation can state it.' }, { status: 400 })
  const logged = await logAuditEvent(supabaseAdmin, { businessId: g.actor.businessId, userId: g.actor.userId, action: 'team.pay_items_changed', resourceType: 'staff_members', resourceId: staff_member_id, request: req, metadata: { changed: Object.keys(patch), items: patch.pay_items?.map(i => ({ kind: i.kind, label: i.label, cents: i.cents })) ?? null } })
  if (logged.error) return NextResponse.json({ error: 'This could not be recorded, so it was not changed. Try again.' }, { status: 500 })
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) clean[k] = v
  const r = await patchHr(g.actor.businessId, staff_member_id, clean)
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json({ ok: true, pay_items: r.hr.pay_items, super_fund: r.hr.super_fund, guardian_agreed_on: r.hr.guardian_agreed_on })
}
export const GET = withErrorCapture('staff/pay-items', _GET)
export const PUT = withErrorCapture('staff/pay-items', _PUT)
