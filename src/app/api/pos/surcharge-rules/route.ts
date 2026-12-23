export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// LIVE-REPAIR-5 A4 — PATCH wrote everything but id (business_id, created_at included) and never
// read the update error. Writable = live pos_surcharge_rules columns (18 Dec 2026) minus id,
// business_id and created_at.
const SURCHARGE_RULE_WRITABLE = [
  'name', 'payment_method', 'surcharge_type', 'surcharge_value', 'is_active', 'payment_type',
  'amount_type', 'amount', 'day_of_week', 'applies_after',
] as const
const SurchargeRulePatchBody = z.object({ id: zId.nullish() }).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: a } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (a?.business_id) return a.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(_req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ rules: [] })
  const [{ data, error: rulesErr }, biz, outs] = await Promise.all([
    supabase.from('pos_surcharge_rules').select('*').eq('business_id', bid).order('created_at'),
    supabase.from('businesses').select('timezone, business_state').eq('id', bid).maybeSingle(),
    supabase.from('pos_outlets').select('id, timezone, state').eq('business_id', bid),
  ])
  for (const e of [rulesErr, biz.error, outs.error]) if (e) console.error('[pos/surcharge-rules]', e.message)
  // POS-2 — where the shop is, for the weekend and holiday surcharge: its own clock and its own state's holidays.
  const venue = { timezone: biz.data?.timezone ?? null, state: biz.data?.business_state ?? null }
  const outlets = Object.fromEntries((outs.data ?? []).map((o: { id: string; timezone: string | null; state: string | null }) => [o.id, { timezone: o.timezone, state: o.state }]))
  return NextResponse.json({ rules: data ?? [], venue, outlets })
}

async function _POST(req: Request, _ctx: unknown, { supabase, businessId: bid }: BusinessContext) {
  const body = await req.json()
  const { name, payment_type, amount_type, amount } = body
  if (!name || !payment_type || !amount_type || amount == null) return NextResponse.json({ error: 'All fields required' }, { status: 400 })
  const { data, error: e } = await supabase.from('pos_surcharge_rules').insert({ business_id: bid, name, payment_type, payment_method: payment_type, amount_type, amount, is_active: true }).select().single()
  if (e) return NextResponse.json({ error: e.message }, { status: 500 })
  return NextResponse.json({ rule: data }, { status: 201 })
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  const parsed = await validateBody(req, SurchargeRulePatchBody)
  if ('error' in parsed) return parsed.error
  const { id, ...rest } = parsed.data as Record<string, unknown>
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const update: Record<string, unknown> = {}
  for (const k of SURCHARGE_RULE_WRITABLE) if (k in rest) update[k] = rest[k]
  if (Object.keys(update).length === 0) return NextResponse.json({ error: 'No writable fields' }, { status: 400 })
  const { error: upErr } = await supabase.from('pos_surcharge_rules').update(update).eq('id', id as string).eq('business_id', bid ?? '')
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  // LIVE-REPAIR-5 B7 — scoped to the caller's business, id required, delete error surfaced
  // (it used to return ok:true whatever happened).
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 })
  const { id } = await req.json().catch(() => ({} as { id?: string }))
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const { error: delErr } = await supabase.from('pos_surcharge_rules').delete().eq('id', id).eq('business_id', bid)
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('pos/surcharge-rules', _GET)
export const POST = withBusinessContext('pos/surcharge-rules', _POST)
export const PATCH = withErrorCapture('pos/surcharge-rules', _PATCH)
export const DELETE = withErrorCapture('pos/surcharge-rules', _DELETE)