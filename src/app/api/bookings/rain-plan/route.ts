export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** BEAT-THEM-1 — the rain plan: what to do about outdoor bookings when rain is coming. Moves tables on a press and sends nothing. No AI call. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { resolveMembership } from '@/lib/access/membership'
import { undoRain } from '@/lib/bookings/rain-changes'
import { approveRain, bringIn, rainPlan, shopZone } from '@/lib/bookings/rain'

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const Body = z.union([z.object({ date, key: z.string().min(1).max(20_000) }), z.object({ date, line_id: z.string().uuid(), to: z.number().int().min(0) }), z.object({ date, shift_id: z.string().min(1).max(80), to: z.string().max(40) }), z.object({ undo: z.string().uuid() })])
async function _GET(_req: Request, _c: unknown, { businessId }: BusinessContext) { return NextResponse.json(await rainPlan(businessId)) }
async function _POST(req: Request, _c: unknown, { businessId, userId }: BusinessContext) {
  const p = await validateBody(req, Body); if ('error' in p) return p.error
  const b = p.data, by = { user_id: userId, name: 'Rain plan' }
  // Orders and hours are money: the owner presses.
  if (!('key' in b) && !(await resolveMembership(userId, businessId))?.is_owner) return NextResponse.json({ error: 'Only the owner can change orders and hours.' }, { status: 403 })
  const r = 'undo' in b ? await undoRain(businessId, b.undo, await shopZone(businessId), by) : 'key' in b ? await bringIn(businessId, b.date, b.key) : await approveRain(businessId, b.date, 'line_id' in b ? { line_id: b.line_id, to: b.to } : { shift_id: b.shift_id, to: b.to }, by)
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 409 })
}
export const GET = withBusinessContext('bookings/rain-plan', _GET)
export const POST = withBusinessContext('bookings/rain-plan', _POST)
