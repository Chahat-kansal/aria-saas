export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getActingStaff } from '@/lib/inventory/staff-session'
import { submitCount } from '@/lib/inventory/count'
import { z } from 'zod'
import { validateOptionalBody, zId, zNumeric } from '@/lib/api/validate'

// M21 B6 — called by the installed inventory staff app, whose offline queue (enqueueSafe) can replay
// an older payload after a deploy: every field optional and wide, unknown keys kept, line lists only
// checked to be lists. The handler keeps its own 400 messages.
const CountBody = z.object({
  product_id: zId.nullish(), counted: zNumeric.nullish(), task_id: zId.nullish(), outlet_id: zId.nullish(), product_name: z.string().nullish(),
}).passthrough()

// INV-STAFF-APP-2 — submit a count. Attributed to the acting staff. The variance (if any) goes to the owner
// review queue; items_on_hand is NEVER mutated here.

type Params = { params: Promise<{ slug: string }> }

async function _POST(req: Request, { params }: Params) {
  const { slug } = await params
  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const acting = await getActingStaff(bid)
  if (!acting) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const bodyParse = await validateOptionalBody(req, CountBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as { product_id?: string; counted?: number; task_id?: string; outlet_id?: string; product_name?: string }
  if (!body.product_id || body.counted == null) return NextResponse.json({ error: 'product_id and counted required' }, { status: 400 })

  const result = await submitCount(supabaseAdmin, {
    businessId: bid, outletIdIn: body.outlet_id ?? null, productId: body.product_id, productName: body.product_name ?? null,
    counted: body.counted, taskId: body.task_id ?? null, staffId: acting.staff_id, staffName: acting.staff_name,
  })
  return NextResponse.json({ ok: true, ...result })
}

export const POST = withErrorCapture('inventory/app/count', _POST)
