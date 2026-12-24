export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { deliveryIcsEvent, meetingIcsEvent } from '@/lib/owner-app/phone-data'
import { resolveMembership } from '@/lib/access/membership'
import { buildIcs } from '@/lib/phone/device-actions'

// PARITY-14+15 P1 (N4) — GET /api/owner/calendar?business_id=X&po=<purchase order id>
// Returns an .ics the phone opens in its OWN calendar app ("Add event"). Aria writes nothing to the
// owner's calendar; the owner taps Add. Scoped: the order must belong to the named business.
async function _GET(req: Request) {
  const sp = new URL(req.url).searchParams
  const c = await ownerRouteContext(sp.get('business_id'))
  if (!c.ok) return c.res
  // FEAT-186 — &app=<application id>: an interview or paid trial both sides have agreed.
  const app = sp.get('app')
  if (app) {
    if (!/^[0-9a-zA-Z_-]{6,64}$/.test(app)) return NextResponse.json({ error: 'app required' }, { status: 400 })
    // People who applied are for the owner and managers, not every till login.
    if (!(await resolveMembership(c.userId, c.businessId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    try {
      const ev = await meetingIcsEvent(c.businessId, app)
      if (!ev) return NextResponse.json({ error: 'No agreed time still to come for that person.' }, { status: 404 })
      return new NextResponse(buildIcs([ev]), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="interview.ics"', 'Cache-Control': 'private, no-store' } })
    } catch (e) {
      console.error('[owner/calendar] interview failed:', (e as Error).message)
      return NextResponse.json({ error: 'unavailable' }, { status: 503 })
    }
  }
  const po = sp.get('po') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(po)) return NextResponse.json({ error: 'po required' }, { status: 400 })
  try {
    const ev = await deliveryIcsEvent(c.businessId, po)
    if (!ev) return NextResponse.json({ error: 'That order has no expected delivery date.' }, { status: 404 })
    return new NextResponse(buildIcs([ev]), {
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'attachment; filename="delivery-' + po.slice(0, 8) + '.ics"',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (e) {
    console.error('[owner/calendar] failed:', (e as Error).message)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
}

export const GET = withErrorCapture('owner/calendar', _GET)
