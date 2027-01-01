export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-WATCH (M96) — today's sales, a line each, and the owner's push setting for them. The owner, or a manager they let see reports, reads it; only the owner changes the push. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { maySeeReports, resolveMembership } from '@/lib/access/membership'
import { ownerDoor } from '@/lib/payments/owner-door'
import { liveToday, loadLive, saveLive, type LiveSettings } from '@/lib/owner-app/live-sales'

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), Query = z.object({ business_id: z.string().optional() }).passthrough()
const Body = z.object({ business_id: z.string(), on: z.boolean(), min: z.number().finite().min(0).max(100_000), quiet_from: hm, quiet_to: hm })
const shown = ({ on, min, quiet_from, quiet_to }: LiveSettings) => ({ on, min, quiet_from, quiet_to })

async function _GET(req: Request) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const c = await ownerRouteContext(q.params.get('business_id')); if (!c.ok) return c.res
  const who = await resolveMembership(c.userId, c.businessId)
  if (!maySeeReports(who)) return NextResponse.json({ error: 'Only the owner, or a manager they allow, can see this.' }, { status: 403 })
  try { return NextResponse.json({ ...(await liveToday(c.businessId)), push: who!.is_owner ? shown(await loadLive(c.businessId)) : null }) }
  catch (e) { console.error('[owner/live]', (e as Error).message); return NextResponse.json({ error: 'The sales could not be read just now. This does not mean there are none.' }, { status: 500 }) }
}
async function _POST(req: Request) {
  const p = await validateBody(req, Body); if ('error' in p) return p.error
  const { business_id, ...s } = p.data, c = await ownerDoor(business_id); if (!c.ok) return c.res
  return NextResponse.json({ push: shown(await saveLive(c.businessId, c.userId, s)) })
}
export const GET = withErrorCapture('owner/live', _GET)
export const POST = withErrorCapture('owner/live', _POST)
