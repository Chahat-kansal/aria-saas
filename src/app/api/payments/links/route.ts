export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-MONEY (M100) — the owner's payment links. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { resolveMembership } from '@/lib/access/membership'
import { makePayLink, payLinks, payReady, payUrl, turnOffLink } from '@/lib/payments/pay'

const Query = z.object({ business_id: z.string().optional() }).passthrough()
const Body = z.discriminatedUnion('action', [z.object({ action: z.literal('make'), business_id: z.string(), what: z.string().max(500), amount: z.number() }), z.object({ action: z.literal('off'), business_id: z.string(), id: z.string().uuid() })])
async function door(id: string | null | undefined) {
  const c = await ownerRouteContext(id); if (!c.ok) return c
  return (await resolveMembership(c.userId, c.businessId))?.is_owner ? c : { ok: false as const, res: NextResponse.json({ error: 'Only the owner can do this.' }, { status: 403 }) }
}
async function view(bid: string) { const [ready, links] = await Promise.all([payReady(bid), payLinks(bid)]); return { ready: ready.ok, why_not: ready.ok ? null : ready.why, links: links.slice(0, 50).map(l => ({ ...l, url: l.state === 'open' ? payUrl(bid, l.id) : null })) } }
async function _GET(req: Request) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const c = await door(q.params.get('business_id')); return c.ok ? NextResponse.json(await view(c.businessId)) : c.res
}
async function _POST(req: Request) {
  const parsed = await validateBody(req, Body); if ('error' in parsed) return parsed.error
  const b = parsed.data, c = await door(b.business_id); if (!c.ok) return c.res
  if (b.action === 'make') { const r = await makePayLink(c.businessId, b.what, b.amount); if (typeof r === 'string') return NextResponse.json({ error: r }, { status: 400 }) }
  else if (!(await turnOffLink(c.businessId, b.id))) return NextResponse.json({ error: 'That link is already paid or off.' }, { status: 409 })
  return NextResponse.json(await view(c.businessId))
}
export const GET = withErrorCapture('payments/links', _GET)
export const POST = withErrorCapture('payments/links', _POST)
