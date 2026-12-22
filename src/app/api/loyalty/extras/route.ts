export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { loadExtras, saveExtras } from '@/lib/loyalty/extras-settings'
import { findBookingExtra } from '@/lib/booking/booking-extra-store'

// STEAL-1 — the owner's switches: join credit (P1) and the booking extra (P3).
const ExtrasBody = z.object({ join_credit: z.boolean().optional(), booking_boost: z.boolean().optional() }).strict()

const ExtrasQuery = z.object({ preview: z.string().optional() }).passthrough()

/** What guests would be shown, so the owner can judge it before switching it on. */
const PREVIEWS = [{ party: 2, time: '09:00' }, { party: 6, time: '12:00' }]

async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const q = validateQuery(req, ExtrasQuery)
  if ('error' in q) return q.error
  const extras = await loadExtras(businessId)
  if (q.data.preview !== 'booking') return NextResponse.json({ extras })
  const booking_preview = await Promise.all(PREVIEWS.map(async p => ({ ...p, extra: await findBookingExtra(businessId, p.time, p.party, true) })))
  return NextResponse.json({ extras, booking_preview })
}

async function _PATCH(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const parsed = await validateBody(req, ExtrasBody)
  if ('error' in parsed) return parsed.error
  return NextResponse.json({ extras: await saveExtras(businessId, parsed.data) })
}

export const GET = withBusinessContext('loyalty/extras:get', _GET)
export const PATCH = withBusinessContext('loyalty/extras:patch', _PATCH)
