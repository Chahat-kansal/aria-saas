export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery, zId } from '@/lib/api/validate'
import { ownerRoute } from '@/lib/staff/team-actor'
import { loadDay, loadPack, orderStock } from '@/lib/aria-live/load'

/** ARIA-LIVE-1 — GET: the shop's real jobs for the Today screen; ?day=1: today's takings by hour. POST: the order the owner held the button for. Owner only. */
const Query = z.object({ day: z.string().optional() }).passthrough()
const Order = z.object({ product_id: zId, supplier_id: zId, quantity: z.number().int().positive().max(10000) }).passthrough()

async function _GET(req: Request) {
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  return NextResponse.json(q.params.get('day') ? await loadDay(own.bid) : await loadPack(own.bid))
}
async function _POST(req: Request) {
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const b = await validateBody(req, Order)
  if ('error' in b) return b.error
  const r = await orderStock(own.bid, { product_id: String(b.data.product_id), supplier_id: String(b.data.supplier_id), quantity: b.data.quantity })
  return NextResponse.json(r.body, { status: r.status })
}
export const GET = withErrorCapture('aria-live', _GET)
export const POST = withErrorCapture('aria-live', _POST)
