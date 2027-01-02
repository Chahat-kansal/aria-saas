export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** BEAT-THEM-1 — the rain plan: what to do about outdoor bookings when rain is coming. Moves tables on a press and sends nothing. No AI call. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { bringIn, rainPlan } from '@/lib/bookings/rain'

const Body = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), key: z.string().min(1).max(20_000) })
async function _GET(_req: Request, _c: unknown, { businessId }: BusinessContext) { return NextResponse.json(await rainPlan(businessId)) }
async function _POST(req: Request, _c: unknown, { businessId }: BusinessContext) {
  const p = await validateBody(req, Body); if ('error' in p) return p.error
  const r = await bringIn(businessId, p.data.date, p.data.key)
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 409 })
}
export const GET = withBusinessContext('bookings/rain-plan', _GET)
export const POST = withBusinessContext('bookings/rain-plan', _POST)
