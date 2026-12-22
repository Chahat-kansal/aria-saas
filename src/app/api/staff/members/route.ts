export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { superRateFor } from '@/lib/staff/pay-tax'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { dollarsToCents } from '@/lib/staff/pay-rates'
import { getBid } from '@/lib/auth/get-bid'
import { trackUsage } from '@/lib/track-usage'
import { z } from 'zod'
import { validateOptionalBody, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ q: z.string().optional(), status: z.string().optional() }).passthrough()

// M21 — a new staff member's profile. The handler keeps its own 'first_name, last_name, and position required'.
const StaffMemberCreateBody = z.object({
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  preferred_name: z.string().nullish(),
  position: z.string().nullish(),
  employment_type: z.string().nullish(),
  personal_email: z.string().nullish(),
  work_email: z.string().nullish(),
  mobile: z.string().nullish(),
  emergency_contact_name: z.string().nullish(),
  emergency_contact_phone: z.string().nullish(),
  emergency_contact_relationship: z.string().nullish(),
  pay_type: z.string().nullish(),
  pay_rate_dollars: zNumeric.nullish(),
  pay_rate_cents: zNumeric.nullish(),
  pay_frequency: z.string().nullish(),
  superannuation_rate: zNumeric.nullish(),
  start_date: z.string().nullish(),
  color: z.string().nullish(),
}).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ members: [] })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const status = searchParams.get('status') ?? 'active'
  const search = searchParams.get('q') ?? ''

  let q = supabase.from('staff_members')
    .select('id, first_name, last_name, preferred_name, position, employment_type, status, personal_email, work_email, mobile, color, portal_enabled, invite_sent_at, user_id, pay_type, pay_rate_cents, start_date, visa_expiry_date, created_at')
    .eq('business_id', bid)
    .order('first_name', { ascending: true })

  if (status !== 'all') q = q.eq('status', status)
  if (search) q = q.or(`first_name.ilike.%${search}%,last_name.ilike.%${search}%,position.ilike.%${search}%`)

  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ members: data ?? [] })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const parsed = await validateOptionalBody(req, StaffMemberCreateBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const first_name = String(body.first_name ?? '').trim()
  const last_name = String(body.last_name ?? '').trim()
  const position = String(body.position ?? '').trim()
  if (!first_name || !last_name || !position) {
    return NextResponse.json({ error: 'first_name, last_name, and position required' }, { status: 400 })
  }

  // MS14 PHASE 2 — plan limit gate, INERT BY DEFAULT (see the outlets route for the full note).
  // Counts ACTIVE staff only: an archived leaver should not consume a seat.
  {
    const { checkLimit } = await import('@/lib/billing/enforce-limits')
    const { count: staffCount } = await supabase.from('staff_members')
      .select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('status', 'active')
    const gate = await checkLimit({ businessId: bid, key: 'staff', current: staffCount ?? 0 })
    if (!gate.allowed) return NextResponse.json({ error: 'plan_limit', message: gate.reason }, { status: 403 })
  }

  const { data, error } = await supabase.from('staff_members').insert({
    business_id: bid,
    first_name, last_name,
    preferred_name: body.preferred_name ?? null,
    position,
    employment_type: body.employment_type ?? 'casual',
    status: 'active',
    personal_email: body.personal_email ?? null,
    work_email: body.work_email ?? null,
    mobile: body.mobile ?? null,
    emergency_contact_name: body.emergency_contact_name ?? null,
    emergency_contact_phone: body.emergency_contact_phone ?? null,
    emergency_contact_relationship: body.emergency_contact_relationship ?? null,
    pay_type: body.pay_type ?? 'hourly',
    pay_rate_cents: body.pay_rate_dollars ? dollarsToCents(body.pay_rate_dollars) : (Number(body.pay_rate_cents) || null),
    pay_frequency: body.pay_frequency ?? 'fortnightly',
    superannuation_rate: superRateFor(body.superannuation_rate),
    start_date: body.start_date ?? null,
    color: body.color ?? '#6366f1',
  }).select('*').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // MS14 PHASE 3 — meter the event the limit is about (fire-and-forget, counts only).
  trackUsage({ business_id: bid, event_type: 'staff_created' })
  return NextResponse.json({ member: data }, { status: 201 })
}

export const GET = withErrorCapture('staff/members', _GET)
export const POST = withErrorCapture('staff/members', _POST)
