export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-MONEY (M109) — the owner's switch for chasing overdue invoices, and the texts as their customer will see them. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { resolveMembership } from '@/lib/access/membership'
import { chaseView, stopCustomer, turnOff, turnOn } from '@/lib/invoices/chase-store'

const Query = z.object({ business_id: z.string().optional() }).passthrough()
const plan = { days: z.array(z.number()).max(10), texts: z.array(z.string().max(1000)).max(10) }
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('preview'), business_id: z.string(), ...plan }), z.object({ action: z.literal('on'), business_id: z.string(), ...plan, print: z.string() }),
  z.object({ action: z.literal('off'), business_id: z.string() }), z.object({ action: z.enum(['stop', 'resume']), business_id: z.string(), customer: z.string().min(1).max(300) }),
])
async function door(id: string | null | undefined) {
  const c = await ownerRouteContext(id); if (!c.ok) return c
  return (await resolveMembership(c.userId, c.businessId))?.is_owner ? c : { ok: false as const, res: NextResponse.json({ error: 'Only the owner can do this.' }, { status: 403 }) }
}
async function _GET(req: Request) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const c = await door(q.params.get('business_id')); return c.ok ? NextResponse.json(await chaseView(c.businessId)) : c.res
}
async function _POST(req: Request) {
  const parsed = await validateBody(req, Body); if ('error' in parsed) return parsed.error
  const b = parsed.data, c = await door(b.business_id); if (!c.ok) return c.res
  if (b.action === 'preview') return NextResponse.json(await chaseView(c.businessId, { days: b.days, texts: b.texts }))
  if (b.action === 'on') { const no = await turnOn(c.businessId, b.days, b.texts, b.print); if (no) return NextResponse.json({ error: no }, { status: 400 }) }
  else if (b.action === 'off') await turnOff(c.businessId)
  else await stopCustomer(c.businessId, b.customer, b.action === 'stop')
  return NextResponse.json(await chaseView(c.businessId))
}
export const GET = withErrorCapture('invoices/chase', _GET)
export const POST = withErrorCapture('invoices/chase', _POST)
