export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { riderClosed, riderToken } from '@/lib/cx/rider'

const RiderBody = z.object({ order_id: z.string().uuid() })
/** CX-APP-2 — the link the shop gives its own driver for one delivery. */
async function _POST(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const parsed = await validateBody(req, RiderBody)
  if ('error' in parsed) return parsed.error
  const { data, error } = await supabaseAdmin.from('pos_online_orders').select('id, status, created_at, fulfillment_type').eq('id', parsed.data.order_id).eq('business_id', businessId).maybeSingle()
  if (error) { console.error('[rider-link] order unread:', error.message); return NextResponse.json({ error: 'The order could not be read. Please try again.' }, { status: 500 }) }
  if (!data) return NextResponse.json({ error: 'That order was not found.' }, { status: 404 })
  if (riderClosed(data)) return NextResponse.json({ error: 'That delivery is already finished.' }, { status: 409 })
  return NextResponse.json({ path: '/deliver/' + riderToken(data.id as string) })
}
export const POST = withBusinessContext('rider-link:make', _POST)
