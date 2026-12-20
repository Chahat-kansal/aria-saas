export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getActingStaff } from '@/lib/inventory/staff-session'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { logWaste, wasteTodaySummary, WASTE_REASONS } from '@/lib/inventory/waste'
import { z } from 'zod'
import { validateOptionalBody, zId, zNumeric } from '@/lib/api/validate'

// M21 B6 — called by the installed inventory staff app, whose offline queue (enqueueSafe) can replay
// an older payload after a deploy: every field optional and wide, unknown keys kept, line lists only
// checked to be lists. The handler keeps its own 400 messages.
const WasteBody = z.object({
  product_id: zId.nullish(), product_name: z.string().nullish(), quantity: zNumeric.nullish(), reason: z.string().nullish(),
  unit: z.string().nullish(), outlet_id: zId.nullish(), staff_id: zId.nullish(), staff_name: z.string().nullish(),
}).passthrough()

// INV-WASTE-1 — staff waste flow. GET = today's waste list + $ total. POST = log waste (decrements
// items_on_hand, attributed; abnormal loss also files a waste_spike review). All attributed to acting staff.

type Params = { params: Promise<{ slug: string }> }

async function _GET(req: Request, { params }: Params) {
  const { slug } = await params
  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const acting = await getActingStaff(bid)
  if (!acting) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const outletId = await resolveOutletId(supabaseAdmin, bid, new URL(req.url).searchParams.get('outlet_id'))
  const today = await wasteTodaySummary(supabaseAdmin, bid, outletId)
  return NextResponse.json({ acting: { id: acting.staff_id, name: acting.staff_name }, reasons: WASTE_REASONS, ...today })
}

async function _POST(req: Request, { params }: Params) {
  const { slug } = await params
  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const acting = await getActingStaff(bid)
  if (!acting) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const bodyParse = await validateOptionalBody(req, WasteBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as { product_id?: string; product_name?: string; quantity?: number; reason?: string; unit?: string; outlet_id?: string; staff_id?: string; staff_name?: string }
  if (!body.product_id || !body.quantity || Number(body.quantity) <= 0) {
    return NextResponse.json({ error: 'product_id and a positive quantity required' }, { status: 400 })
  }

  // Offline-queue replay: if body.staff_id differs from the current cookie (staff switched between enqueue
  // and reconnect), use the original staff identity — validated against this business to prevent spoofing.
  let useStaffId = acting.staff_id, useStaffName = acting.staff_name
  if (body.staff_id && body.staff_id !== acting.staff_id) {
    const { data: orig } = await supabaseAdmin.from('pos_staff')
      .select('id, name').eq('id', body.staff_id).eq('business_id', bid).eq('is_active', true).maybeSingle()
    if (orig) { useStaffId = orig.id as string; useStaffName = (orig.name as string) ?? acting.staff_name }
  }

  const result = await logWaste(supabaseAdmin, {
    businessId: bid, outletIdIn: body.outlet_id ?? null, productId: body.product_id, productName: body.product_name ?? null,
    quantity: body.quantity, unit: body.unit ?? null, reason: body.reason ?? null, staffId: useStaffId, staffName: useStaffName,
  })
  return NextResponse.json({ ok: true, ...result })
}

export const GET = withErrorCapture('inventory/app/waste:get', _GET)
export const POST = withErrorCapture('inventory/app/waste:post', _POST)
