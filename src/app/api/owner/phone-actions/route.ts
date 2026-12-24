export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { resolveMembership } from '@/lib/access/membership'
import { loadPhoneActions } from '@/lib/owner-app/phone-data'

// PARITY-14+15 P1 (N4, N5) — GET /api/owner/phone-actions?business_id=X
//   late_staff: rostered, not clocked in → a drafted text the owner sends from THEIR phone (sms: link)
//   deliveries: open purchase orders due in 14 days → "Add to calendar" (.ics via /api/owner/calendar)
// Read-only. Nothing is sent or written by this route.
async function _GET(req: Request) {
  const c = await ownerRouteContext(new URL(req.url).searchParams.get('business_id'))
  if (!c.ok) return c.res
  const { data: biz, error } = await supabaseAdmin.from('businesses').select('name').eq('id', c.businessId).maybeSingle()
  if (error) return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  try {
    return NextResponse.json(await loadPhoneActions(c.businessId, String(biz?.name ?? 'work'), new Date(), { hiring: (await resolveMembership(c.userId, c.businessId)) !== null }), { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    console.error('[owner/phone-actions] load failed:', (e as Error).message)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
}

export const GET = withErrorCapture('owner/phone-actions', _GET)
