export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logTeamUse, routeGate, ownerRoute } from '@/lib/staff/team-actor'
import { logAuditEvent } from '@/lib/audit'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { dollarsToCents, centsToDisplay } from '@/lib/staff/pay-rates'
import { z } from 'zod'
import { validateOptionalBody, zNumeric } from '@/lib/api/validate'

// M21 — one pay rate for a staff member (no in-repo caller, so everything stored is left wide). The handler keeps its own messages.
const PayRateBody = z.object({
  hourly_rate_dollars: zNumeric.nullish(),
  hourly_rate_cents: zNumeric.nullish(),
  rate_type: z.unknown(),
  applies_to_days: z.unknown(),
  applies_from_time: z.unknown(),
  applies_until_time: z.unknown(),
  effective_from: z.unknown(),
  effective_until: z.unknown(),
  notes: z.unknown(),
}).passthrough()

async function _GET(_req: Request, { params }: { params: { id: string } }) {
  // TEAM-3 — the owner as before, or a staff member the owner has let see pay rates (team-actor.ts).
  const g = await routeGate('see_pay_rates')
  if ('denied' in g) return g.denied
  const { db: supabase, user, bid, actor } = g

  const { data: member } = await supabaseAdmin.from('staff_members').select('id').eq('id', params.id).eq('business_id', bid).maybeSingle()
  if (!member) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  { const refused = await logTeamUse(actor, 'see_pay_rates', 'Looked at pay rates', { type: 'staff_members', id: params.id }); if (refused) return refused }

  const { data, error } = await supabase.from('staff_pay_rates').select('*').eq('staff_member_id', params.id).eq('business_id', bid).order('effective_from', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rates = (data ?? []).map(r => ({ ...r, hourly_rate_dollars: centsToDisplay(Number(r.hourly_rate_cents)) }))
  return NextResponse.json({ rates })
}

async function _POST(req: Request, { params }: { params: { id: string } }) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid, db: supabase } = g

  const { data: member, error: memberErr } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name').eq('id', params.id).eq('business_id', bid).maybeSingle()
  if (memberErr) return NextResponse.json({ error: memberErr.message }, { status: 500 })
  if (!member) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, PayRateBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const hourly_rate_cents = body.hourly_rate_dollars ? dollarsToCents(body.hourly_rate_dollars) : Number(body.hourly_rate_cents) || 0
  if (!hourly_rate_cents) return NextResponse.json({ error: 'hourly_rate_dollars or hourly_rate_cents required' }, { status: 400 })

  const logged = await logAuditEvent(supabaseAdmin, { businessId: bid, userId: g.user.id, action: 'team.pay_changed', resourceType: 'staff_member', resourceId: params.id, request: req, metadata: { staff_name: `${member.first_name ?? ''} ${member.last_name ?? ''}`.trim(), what: ['dated_rate'], from: String(body.effective_from ?? '') } })
  if (logged.error) return NextResponse.json({ error: 'This could not be recorded, so nothing was changed. Try again.' }, { status: 500 })
  const { data, error } = await supabase.from('staff_pay_rates').insert({
    business_id: bid,
    staff_member_id: params.id,
    rate_type: body.rate_type ?? 'default',
    hourly_rate_cents,
    applies_to_days: body.applies_to_days ?? null,
    applies_from_time: body.applies_from_time ?? null,
    applies_until_time: body.applies_until_time ?? null,
    effective_from: body.effective_from ?? new Date().toISOString().slice(0, 10),
    effective_until: body.effective_until ?? null,
    notes: body.notes ?? null,
  }).select('*').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ rate: { ...data, hourly_rate_dollars: centsToDisplay(Number(data.hourly_rate_cents)) } }, { status: 201 })
}

export const GET = withErrorCapture('staff/members/[id]/pay-rates', _GET)
export const POST = withErrorCapture('staff/members/[id]/pay-rates', _POST)
