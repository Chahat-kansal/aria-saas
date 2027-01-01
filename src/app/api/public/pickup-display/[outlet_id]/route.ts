export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'

type Params = { params: Promise<{ outlet_id: string }> | { outlet_id: string } }

// SECURITY-P5 Tier 4 — pickup-display/[outlet_id]/page.tsx used to query pos_online_orders
// directly from the browser via the anon key, relying on a `tracker_public_read` RLS policy whose
// USING clause was unconditionally `true` — any anon caller could select ANY columns (including
// customer_email/customer_phone/delivery_address/payment_intent_id) for ANY business's orders with
// no filter at all, not just the 5 narrow non-PII columns this kiosk screen actually renders.
// Moving the read behind a server route (matching the pattern order-track/[orderNumber]/route.ts
// and menu/[slug]/order/[orderNumber]/page.tsx already use) lets the anon RLS policy be removed
// entirely while keeping this screen's exact same behavior.
export async function GET(req: Request, { params }: Params) {
  const { outlet_id } = 'then' in params ? await params : params
  if (!outlet_id) return NextResponse.json({ error: 'outlet_id required' }, { status: 400 })

  if (!/^[0-9a-f-]{36}$/i.test(outlet_id)) return NextResponse.json({ error: 'This screen link does not match a venue.' }, { status: 404 })
  const { data: outlet, error: outletErr } = await supabaseAdmin.from('pos_outlets').select('id, business_id, is_default').eq('id', outlet_id).eq('is_active', true).maybeSingle()
  if (outletErr) {
    console.error('[pickup-display] outlet read failed:', outletErr.message)
    return NextResponse.json({ error: 'The screen could not load. It will try again.' }, { status: 500 })
  }
  if (!outlet?.business_id) return NextResponse.json({ error: 'This screen link does not match a venue.' }, { status: 404 })
  const { data: biz, error: readErr } = await supabaseAdmin.from('businesses').select('name, timezone, logo_url').eq('id', outlet.business_id as string).eq('is_active', true).maybeSingle()
  if (readErr) {
    console.error('[pickup-display] business read failed:', readErr.message)
    return NextResponse.json({ error: 'The screen could not be loaded.' }, { status: 500 })
  }
  if (!biz) return NextResponse.json({ error: 'This screen link does not match a venue.' }, { status: 404 })

  // EXTERNAL-1 — the list was filtered on the order's outlet, and no order had one, so this screen was always
  // empty. New orders carry it (place-order). An order without one belongs to the venue's main outlet.
  // 'accepted' is the word both order screens save when staff take an order, and it was not in the list.
  // Orders older than today's trade are left out: one that was never closed would stay up for good.
  const since = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString()
  let q = supabaseAdmin
    .from('pos_online_orders')
    .select('id, order_number, customer_name, status, updated_at')
    .eq('business_id', outlet.business_id as string)
    .in('status', ['accepted', 'confirmed', 'preparing', 'ready'])
    .gte('created_at', since)
  q = outlet.is_default ? q.or(`outlet_id.eq.${outlet_id},outlet_id.is.null`) : q.eq('outlet_id', outlet_id)
  const { data: orders, error } = await q.order('updated_at', { ascending: true }).limit(30)
  if (error) {
    console.error('[pickup-display] orders read failed:', error.message)
    return NextResponse.json({ error: 'The screen could not load. It will try again.' }, { status: 500 })
  }

  return NextResponse.json({
    bizName: biz.name, logo_url: (biz.logo_url as string | null) ?? null, timezone: (biz.timezone as string | null) || 'Australia/Melbourne',
    // A public screen, and a public address: first name only.
    orders: (orders ?? []).map(o => ({ ...o, customer_name: String(o.customer_name ?? '').trim().split(/\s+/)[0] })),
  })
}
