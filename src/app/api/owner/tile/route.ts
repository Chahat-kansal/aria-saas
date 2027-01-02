export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { loadTile } from '@/lib/owner-app/phone-data'

// PARITY-14+15 P1 (N3) — GET /api/owner/tile?business_id=X — the home-screen "today so far" tile:
// takings vs a typical same weekday by this time, decisions waiting, alerts. Cached by owner-sw.js
// for offline ("as of" stamped). A failed read is a 503, never zeros.
async function _GET(req: Request) {
  const c = await ownerRouteContext(new URL(req.url).searchParams.get('business_id'))
  if (!c.ok) return c.res
  try {
    return NextResponse.json(await loadTile(c.businessId, new Date(), { days: new URL(req.url).searchParams.get('days') === '1' }), { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    console.error('[owner/tile] load failed:', (e as Error).message)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
}

export const GET = withErrorCapture('owner/tile', _GET)
