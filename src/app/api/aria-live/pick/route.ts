export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery, zId } from '@/lib/api/validate'
import { ownerRoute } from '@/lib/staff/team-actor'
import { chosenPrice, chosenShift, chosenStock, pickPrice, pickShift, pickStock, putOn } from '@/lib/aria-live/load'

/**
 * ARIA-LIVE-1 — when nothing is urgent the owner picks what to do with Aria. GET ?of=stock|price|shift: what there is to choose from;
 * with &id= (or &date=&start=&end= for a shift): that one, ready to act on. POST: put this person on that shift. Owner only.
 */
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/), hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const Query = z.object({ of: z.enum(['stock', 'price', 'shift']), id: zId.optional(), date: ymd.optional(), start: hm.optional(), end: hm.optional() }).passthrough()
const Shift = z.object({ date: ymd, start: hm, end: hm, staff_id: zId }).passthrough()

async function _GET(req: Request) {
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const g = (k: string) => q.params.get(k) ?? '', of = g('of'), id = g('id')
  if (of === 'shift') {
    if (!g('date')) return NextResponse.json(await pickShift(own.bid))
    if (!g('start') || !g('end') || g('start') === g('end')) return NextResponse.json({ error: 'Pick a start and a finish.' }, { status: 400 })
    const r = await chosenShift(own.bid, { date: g('date'), start: g('start'), end: g('end') })
    return 'error' in r ? NextResponse.json(r, { status: 400 }) : NextResponse.json(r)
  }
  if (!id) return NextResponse.json({ items: of === 'stock' ? await pickStock(own.bid) : await pickPrice(own.bid) })
  const r = of === 'stock' ? await chosenStock(own.bid, id) : await chosenPrice(own.bid, id)
  return r ? NextResponse.json(r) : NextResponse.json({ error: 'That item is no longer there.' }, { status: 404 })
}
async function _POST(req: Request) {
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const b = await validateBody(req, Shift)
  if ('error' in b) return b.error
  const { date, start, end, staff_id } = b.data
  if (start === end) return NextResponse.json({ error: 'Pick a start and a finish.' }, { status: 400 })
  const r = await putOn(own.bid, { date, start, end, staff_id: String(staff_id) })
  return NextResponse.json(r.body, { status: r.status })
}
export const GET = withErrorCapture('aria-live/pick', _GET)
export const POST = withErrorCapture('aria-live/pick', _POST)
