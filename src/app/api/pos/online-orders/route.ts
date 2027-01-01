export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { handOvers } from '@/lib/licence/age-store'
import { cardMoney, isOver } from '@/lib/payments/owed'
import { loadShop } from '@/lib/payments/shop-stripe'
import { moneyAfterReject } from '@/lib/payments/refund'
import { mayComplete } from '@/lib/licence/age'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ limit: z.string().optional(), status: z.string().optional() }).passthrough()

// M21 — an online-order status change. The handler keeps its own 'id and status required'.
const OnlineOrderPatchBody = z.object({
  id: zId.nullish(),
  status: z.string().nullish(),
  rejection_reason: z.string().nullish(),
  estimated_ready_at: z.string().nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ orders: [] })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const status = searchParams.get('status')
  const limit  = parseInt(searchParams.get('limit') ?? '50')

  let q = supabase.from('pos_online_orders')
    .select('id, order_number, customer_name, customer_phone, customer_email, status, total, notes, source, pickup_time, created_at, updated_at, items, customer_id, estimated_ready_at, fulfillment_type, subtotal, delivery_fee, delivery_address, stripe_payment_intent_id, stripe_payment_status')
    .eq('business_id', bid)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (status) {
    q = q.eq('status', status)
  } else {
    q = q.not('status', 'eq', 'archived')
  }

  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // M222 — for an order with 18+ goods: whether ID was checked, or the hand-over refused.
  const hands = await handOvers(bid, (data ?? []) as Array<{ id: string; created_at: string; items: unknown }>)
  if (hands.error) console.error('[online-orders] hand-overs not read:', hands.error)
  // MS-MONEY (M93d) — for an order paid by card online: what was paid, what went back, what is still owed.
  const shop = (data ?? []).some(o => o.stripe_payment_status === 'succeeded') ? await loadShop(bid).catch((e: Error) => { console.error('[online-orders] refunds not read:', e.message); return null }) : null
  return NextResponse.json({ orders: (data ?? []).map(({ stripe_payment_intent_id, stripe_payment_status, ...o }) => {
    const card = shop && cardMoney({ ...o, stripe_payment_intent_id, stripe_payment_status } as Parameters<typeof cardMoney>[0], shop)
    return { ...o, ...(hands.by.has(o.id as string) ? { hand_over: hands.by.get(o.id as string) } : {}), ...(card ? { card } : {}) }
  }) })
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 })
  const parsed = await validateBody(req, OnlineOrderPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { id, status, rejection_reason, estimated_ready_at } = body
  if (!id || !status) return NextResponse.json({ error: 'id and status required' }, { status: 400 })
  if (status === 'completed') {
    const { data: o, error: readErr } = await supabaseAdmin.from('pos_online_orders').select('id, created_at, items').eq('id', id as string).eq('business_id', bid).maybeSingle()
    if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
    const h = o ? await handOvers(bid, [o as { id: string; created_at: string; items: unknown }]) : null
    const why = o && !h?.error ? mayComplete(o.items, h?.by.get(o.id as string)) : null
    if (why) return NextResponse.json({ error: why, check_id: true }, { status: 409 })
  }
  const update: Record<string, unknown> = { status, updated_at: new Date().toISOString() }
  if (status === 'accepted') update.accepted_at = new Date().toISOString()
  if (status === 'rejected') { update.rejected_at = new Date().toISOString(); update.rejection_reason = rejection_reason || 'Unable to fulfil' }
  if (status === 'ready') update.estimated_ready_at = new Date().toISOString()
  if (estimated_ready_at) update.estimated_ready_at = estimated_ready_at
  const { data, error } = await supabaseAdmin.from('pos_online_orders').update(update).eq('id', id as string).eq('business_id', bid).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // This door has no refund button, so a paid order called off here is owed.
  if (isOver(status)) await moneyAfterReject(bid, id as string, user.id, { refund: false }).catch((e: Error) => console.error('[online-orders] refund not noted:', id, e.message))
  return NextResponse.json({ order: data })
}

export const GET   = withErrorCapture('pos/online-orders', _GET)
export const PATCH = withErrorCapture('pos/online-orders', _PATCH)
