export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, zNumeric } from '@/lib/api/validate'

// M21 — a future cost change. The handler keeps its own 'product_id, new_cost, effective_date required'.
const CostChangeBody = z.object({
  product_id: zId.nullish(),
  new_cost: zNumeric.nullish(),
  effective_date: z.string().nullish(),
}).passthrough()

// M21 — which scheduled change to remove.
const CostChangeDeleteBody = z.object({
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
  const { data, error: readErr } = await supabase.from('pos_scheduled_cost_changes')
    .select('*, pos_products(name, cost_price)')
    .eq('business_id', bid).eq('applied', false)
    .order('effective_date', { ascending: true })
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
  return NextResponse.json({ changes: data ?? [] })
}

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, CostChangeBody)
  if ('error' in parsed) return parsed.error
  const { product_id, new_cost, effective_date } = parsed.data
  if (!product_id || new_cost == null || !effective_date) return NextResponse.json({ error: 'product_id, new_cost, effective_date required' }, { status: 400 })
  const { data, error: e } = await supabase.from('pos_scheduled_cost_changes').insert({ business_id: bid, product_id, new_cost, effective_date }).select().single()
  if (e) return NextResponse.json({ error: e.message }, { status: 500 })
  return NextResponse.json({ change: data }, { status: 201 })
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  const parsed = await validateBody(req, CostChangeDeleteBody)
  if ('error' in parsed) return parsed.error
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const { id } = parsed.data
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const { error: e } = await supabase.from('pos_scheduled_cost_changes').delete().eq('id', id).eq('business_id', bid)
  if (e) return NextResponse.json({ error: e.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('pos/scheduled-cost-changes', _GET)
export const POST = withBusinessContext('pos/scheduled-cost-changes', _POST)
export const DELETE = withErrorCapture('pos/scheduled-cost-changes', _DELETE)