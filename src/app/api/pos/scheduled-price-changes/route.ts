export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, zNumeric } from '@/lib/api/validate'

// M21 — schedule one future price. The handler keeps its own 'required' message.
const ScheduleCreateBody = z.object({
  product_id: zId.nullish(),
  new_price: zNumeric.nullish(),
  reason: z.unknown(),
  effective_date: z.unknown(),
  effective_at: z.unknown(),
}).passthrough()

// M21 — cancel (or re-status) one scheduled change.
const ScheduleUpdateBody = z.object({
  id: zId.nullish(),
  status: z.unknown(),
}).passthrough()

// M21 — delete one scheduled change by id.
const ScheduleDeleteBody = z.object({
  id: zId.nullish(),
}).passthrough()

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
  if (!bid) return NextResponse.json({ changes: [] })
  const { data, error: readErr } = await supabase.from('pos_scheduled_price_changes')
    .select('*, pos_products(name, price)')
    .eq('business_id', bid).eq('applied', false)
    .order('effective_date', { ascending: true })
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
  return NextResponse.json({ changes: data ?? [] })
}

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, ScheduleCreateBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { product_id, new_price, reason } = body
  const effectiveDate = body.effective_date ?? body.effective_at
  if (!product_id || new_price == null || !effectiveDate) return NextResponse.json({ error: 'product_id, new_price, effective_date required' }, { status: 400 })
  const { data, error: e } = await supabase.from('pos_scheduled_price_changes').insert({
    business_id: bid, product_id, new_price,
    effective_date: effectiveDate,
    reason: reason ? String(reason).slice(0, 500) : null,
  }).select().single()
  if (e) return NextResponse.json({ error: e.message }, { status: 500 })
  return NextResponse.json({ change: data }, { status: 201 })
}

async function _PATCH(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, ScheduleUpdateBody)
  if ('error' in parsed) return parsed.error
  const { id, status } = parsed.data
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const { error: e } = await supabase.from('pos_scheduled_price_changes').update({ status: status ?? 'cancelled' }).eq('id', id).eq('business_id', bid)
  if (e) return NextResponse.json({ error: e.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  const parsed = await validateBody(req, ScheduleDeleteBody)
  if ('error' in parsed) return parsed.error
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const { id } = parsed.data
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const { error: e } = await supabase.from('pos_scheduled_price_changes').delete().eq('id', id).eq('business_id', bid)
  if (e) return NextResponse.json({ error: e.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('pos/scheduled-price-changes', _GET)
export const POST = withBusinessContext('pos/scheduled-price-changes', _POST)
export const PATCH = withBusinessContext('pos/scheduled-price-changes', _PATCH)
export const DELETE = withErrorCapture('pos/scheduled-price-changes', _DELETE)