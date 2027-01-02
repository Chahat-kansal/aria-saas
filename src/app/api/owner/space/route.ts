export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery, zId } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { requireOwner, resolveMembership } from '@/lib/access/membership'
import { loadShelf, loadShop, loadSold, loadWeek } from '@/lib/owner-app/space-data'
import { loadDays, loadFilm } from '@/lib/owner-app/replay-data'

const Query = z.object({
  business_id: zId, see: z.enum(['shop', 'shelf', 'sales', 'sold', 'days', 'day']),
  back: z.string().regex(/^\d{1,2}$/).optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), hour: z.string().regex(/^(\d|1\d|2[0-3])$/).optional(),
}).passthrough()

/** ARIA-PHONE-6 — GET /api/owner/space?business_id=&see=shop|shelf|sales|sold|days|day: what the phone's 3D rooms show. Read only and the owner's only, because it holds bills, prices and takings. A failed read is a 503, never an empty shop. */
async function _GET(req: Request) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const g = (k: string) => q.params.get(k)
  const c = await ownerRouteContext(g('business_id'))
  if (!c.ok) return c.res
  const denied = requireOwner(await resolveMembership(c.userId, c.businessId))
  if (denied) return denied
  const see = g('see')
  if (see === 'sold' && (!g('date') || g('hour') === null)) return NextResponse.json({ error: 'Pick a day and an hour.' }, { status: 400 })
  if (see === 'day' && !g('date')) return NextResponse.json({ error: 'Pick a day.' }, { status: 400 })
  try {
    const body = see === 'days' ? await loadDays(c.businessId) : see === 'day' ? await loadFilm(c.businessId, g('date')!) : see === 'shop' ? await loadShop(c.businessId) : see === 'shelf' ? await loadShelf(c.businessId) : see === 'sales' ? await loadWeek(c.businessId, Number(g('back') ?? 0)) : await loadSold(c.businessId, g('date')!, Number(g('hour')))
    return NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    console.error('[owner/space] load failed:', (e as Error).message)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
}
export const GET = withErrorCapture('owner/space', _GET)
