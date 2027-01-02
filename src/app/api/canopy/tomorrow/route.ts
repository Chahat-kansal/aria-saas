export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery, zId } from '@/lib/api/validate'
import { doTomorrow, planTomorrow } from '@/lib/canopy/tomorrow'

/** CANOPY-TOMORROW-1 — GET ?after=<the day on screen>: the next trading day, worked out. Writes nothing. POST: the owner's yes, for exactly the lines sent. */
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/), at = z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/)
const Query = z.object({ after: ymd })
const Body = z.object({
  date: ymd,
  orders: z.array(z.object({ supplier_id: zId, lines: z.array(z.object({ id: zId, qty: z.number().int().min(1).max(9999) })).min(1).max(60) })).max(40),
  fill: z.array(z.object({ id: zId, staff_id: zId })).max(12),
  build: z.array(z.object({ staff_id: zId, start: at, end: at, break_minutes: z.number().int().min(0).max(240), role: z.string().max(80).nullable(), outlet_id: zId.nullable() }).refine(s => s.end > s.start)).max(40),
})
async function _GET(req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const q = validateQuery(req, Query)
  return 'error' in q ? q.error : NextResponse.json(await planTomorrow(supabase, businessId, q.data.after))
}
async function _POST(req: Request, _c: unknown, { businessId }: BusinessContext) {
  const b = await validateBody(req, Body)
  if ('error' in b) return b.error
  if (b.data.build.some(s => s.start.slice(0, 10) !== b.data.date)) return NextResponse.json({ error: 'Those shifts are for another day.' }, { status: 400 })
  return NextResponse.json({ done: await doTomorrow(businessId, b.data as Parameters<typeof doTomorrow>[1]) })
}
export const GET = withBusinessContext('canopy/tomorrow', _GET)
export const POST = withBusinessContext('canopy/tomorrow', _POST)
