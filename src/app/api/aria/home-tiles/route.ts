export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
/**
 * M56 — the numbers on Home. GET ?business_id=&catalogue=1 → tiles, an offer, and the list to pick from. POST { business_id, pin | unpin | no }.
 * The owner, or a manager the owner lets see reports, may look; the owner's Home is the owner's to change. No model.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { maySeeReports, requireOwner, resolveMembership } from '@/lib/access/membership'
import { changeTiles, loadHomeTiles } from '@/lib/home-tiles/load'
import { MOST_TILES } from '@/lib/home-tiles/habit'

const Query = z.object({ business_id: z.string().optional(), catalogue: z.string().optional() }).passthrough()
const key = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/).optional()
const Body = z.object({ business_id: z.string(), pin: key, unpin: key, no: key })

async function _GET(req: Request) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const c = await ownerRouteContext(q.params.get('business_id'))
  if (!c.ok) return c.res
  const me = await resolveMembership(c.userId, c.businessId)
  if (!maySeeReports(me)) return NextResponse.json({ error: 'Only the owner, or a manager who may see reports, can see this.' }, { status: 403 })
  const d = await loadHomeTiles(c.businessId, c.userId, { catalogue: q.params.get('catalogue') === '1' })
  return NextResponse.json({ ...d, offer: me!.is_owner ? d.offer : null, can_edit: me!.is_owner })
}
async function _POST(req: Request) {
  const b = await validateBody(req, Body)
  if ('error' in b) return b.error
  const c = await ownerRouteContext(b.data.business_id)
  if (!c.ok) return c.res
  const no = requireOwner(await resolveMembership(c.userId, c.businessId))
  if (no) return no
  const r = await changeTiles(c.businessId, b.data)
  return r.full ? NextResponse.json({ error: `Home holds ${MOST_TILES} numbers. Take one off first.` }, { status: 409 }) : NextResponse.json({ ok: true, keys: r.doc.keys })
}
export const GET = withErrorCapture('aria/home-tiles', _GET)
export const POST = withErrorCapture('aria/home-tiles', _POST)
