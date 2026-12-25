export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { superRateFor } from '@/lib/staff/pay-tax'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { setAppAccess } from '@/lib/staff/app-access'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { dollarsToCents, followRate } from '@/lib/staff/pay-rates'
import { logAuditEvent } from '@/lib/audit'
import { ownerRoute } from '@/lib/staff/team-actor'
import { z } from 'zod'
import { validateOptionalBody, zNumeric } from '@/lib/api/validate'
import { changesBankDetails } from '@/lib/auth/sensitive-change'
import { hasValidStepUp, stepUpRequired } from '@/lib/auth/step-up'

// M21 — a partial edit of one staff member (the edit page sends the whole row). The handler keeps its own allow-lists.
const StaffMemberPatchBody = z.object({
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  preferred_name: z.string().nullish(),
  position: z.string().nullish(),
  employment_type: z.string().nullish(),
  status: z.string().nullish(),
  personal_email: z.string().nullish(),
  work_email: z.string().nullish(),
  mobile: z.string().nullish(),
  color: z.string().nullish(),
  pay_type: z.string().nullish(),
  pay_frequency: z.string().nullish(),
  visa_type: z.string().nullish(),
  visa_subclass: z.string().nullish(),
  notes: z.string().nullish(),
  emergency_contact_name: z.string().nullish(),
  emergency_contact_phone: z.string().nullish(),
  emergency_contact_relationship: z.string().nullish(),
  bank_account_name: z.string().nullish(),
  bank_bsb: z.string().nullish(),
  bank_account_number: z.string().nullish(),
  tax_file_number: z.string().nullish(),
  start_date: z.string().nullish(),
  end_date: z.string().nullish(),
  date_of_birth: z.string().nullish(),
  right_to_work_verified_date: z.string().nullish(),
  visa_expiry_date: z.string().nullish(),
  passport_expiry_date: z.string().nullish(),
  portal_enabled: z.boolean().nullish(),
  right_to_work_verified: z.boolean().nullish(),
  // FIX-MONEY-1 P9 — sent by the payroll page's "tax-free threshold" checkbox; never written before.
  tax_free_threshold: z.boolean().nullish(),
  pay_rate_dollars: zNumeric.nullish(),
  pay_rate_cents: zNumeric.nullish(),
  superannuation_rate: zNumeric.nullish(),
}).passthrough()

async function _GET(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Fetch the member directly by ID using admin client (no RLS interference)
  const { data, error } = await supabaseAdmin.from('staff_members')
    .select('*, staff_member_skills(skill_id, certified_at, staff_skills(id, name, color)), staff_pay_rates(*), staff_documents(*), staff_leave!staff_leave_staff_id_fkey(id, leave_type, start_date, end_date, days_taken, status)')
    .eq('id', params.id)
    .maybeSingle()

  if (!data || error) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Verify the member belongs to a business owned by this user
  const { data: biz } = await supabaseAdmin.from('businesses')
    .select('id')
    .eq('id', data.business_id)
    .eq('user_id', user.id)
    .maybeSingle()

  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  return NextResponse.json({ member: data })
}

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const { user, bid, db: supabase } = own

  const { data: existing, error: existingErr } = await supabase.from('staff_members').select('id, business_id, bank_bsb, bank_account_number, bank_account_name').eq('id', params.id).maybeSingle()
  if (existingErr) return NextResponse.json({ error: existingErr.message }, { status: 500 })
  if (!existing || existing.business_id !== bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, StaffMemberPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  // AUTH-HARDEN-1 P3 — changing where a staff member's pay goes needs a fresh step-up.
  if (changesBankDetails(existing, body, ['bank_bsb', 'bank_account_number', 'bank_account_name'])
      && !hasValidStepUp(req, user.id)) return stepUpRequired()
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }

  const textFields = ['first_name','last_name','preferred_name','position','employment_type','status','personal_email','work_email','mobile','color','pay_type','pay_frequency','visa_type','visa_subclass','notes','emergency_contact_name','emergency_contact_phone','emergency_contact_relationship','bank_account_name','bank_bsb','bank_account_number','tax_file_number']
  for (const f of textFields) {
    if (f in body) update[f] = body[f] === '' ? null : body[f]
  }
  // FIX-MONEY-1 P9 — staff_members.tax_free_threshold (boolean, default true) decides the PAYG scale
  // payroll withholds at; this route silently dropped it, so the payroll page's checkbox never saved.
  for (const f of ['portal_enabled','right_to_work_verified','tax_free_threshold']) {
    if (typeof body[f] === 'boolean') update[f] = body[f]
  }
  if (body.pay_rate_dollars !== undefined) {
    update.pay_rate_cents = dollarsToCents(body.pay_rate_dollars as number | string)
  } else if (body.pay_rate_cents !== undefined) {
    update.pay_rate_cents = Number(body.pay_rate_cents) || null
  }
  if (body.superannuation_rate !== undefined) update.superannuation_rate = superRateFor(body.superannuation_rate)
  for (const f of ['start_date','end_date','date_of_birth','right_to_work_verified_date','visa_expiry_date','passport_expiry_date']) {
    if (f in body) update[f] = body[f] ?? null
  }

  // TEAM-3 — who changed someone's pay is on the record, first, and without the figures: more people can read the log than may see pay.
  const pay = ['pay_rate_cents', 'pay_type', 'pay_frequency', 'superannuation_rate'].filter(k => k in update)
  if (pay.length) {
    const { data: was, error: wasErr } = await supabaseAdmin.from('staff_members').select('first_name,last_name,pay_rate_cents,pay_type,pay_frequency,superannuation_rate').eq('id', params.id).eq('business_id', bid).maybeSingle()
    if (wasErr) return NextResponse.json({ error: wasErr.message }, { status: 500 })
    const old = (was ?? {}) as Record<string, unknown>, moved = pay.filter(k => String(old[k] ?? '') !== String(update[k] ?? ''))
    if (moved.length) {
      const logged = await logAuditEvent(supabaseAdmin, { businessId: bid, userId: user.id, action: 'team.pay_changed', resourceType: 'staff_member', resourceId: params.id, request: req, metadata: { staff_name: `${old.first_name ?? ''} ${old.last_name ?? ''}`.trim(), what: moved } })
      if (logged.error) return NextResponse.json({ error: 'This could not be recorded, so nothing was changed. Try again.' }, { status: 500 })
    }
  }

  // TEAM-8 S3 — switching the staff app off here does everything the switch on their page does.
  if (update.portal_enabled === false) {
    const off = await setAppAccess(bid, params.id, false)
    if (!off.ok) return NextResponse.json({ error: off.error }, { status: off.status })
  }

  const { data, error } = await supabase.from('staff_members').update(update).eq('id', params.id).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const behind = update.pay_rate_cents ? await followRate(bid, params.id, Number(update.pay_rate_cents)) : null
  if (behind) return NextResponse.json({ error: `The profile is saved, but this person also has a dated pay rate and that could not be changed (${behind}). Pay still uses the old rate. Try again.` }, { status: 500 })
  return NextResponse.json({ member: data })
}

async function _DELETE(_req: Request, { params }: { params: { id: string } }) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const { user, bid, db: supabase } = own

  const { data: existing } = await supabase.from('staff_members').select('id, business_id').eq('id', params.id).maybeSingle()
  if (!existing || existing.business_id !== bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { error } = await supabase.from('staff_members')
    .update({ status: 'terminated', end_date: new Date().toISOString().slice(0, 10), updated_at: new Date().toISOString() })
    .eq('id', params.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/members/[id]', _GET)
export const PATCH = withErrorCapture('staff/members/[id]', _PATCH)
export const DELETE = withErrorCapture('staff/members/[id]', _DELETE)
