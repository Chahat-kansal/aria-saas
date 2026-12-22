export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { loadExtras, saveExtras } from '@/lib/loyalty/extras-settings'

// STEAL-1 — the owner's switches: join credit (P1) and the booking extra (P3).
const ExtrasBody = z.object({ join_credit: z.boolean().optional(), booking_boost: z.boolean().optional() }).strict()

async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  return NextResponse.json({ extras: await loadExtras(businessId) })
}

async function _PATCH(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const parsed = await validateBody(req, ExtrasBody)
  if ('error' in parsed) return parsed.error
  return NextResponse.json({ extras: await saveExtras(businessId, parsed.data) })
}

export const GET = withBusinessContext('loyalty/extras:get', _GET)
export const PATCH = withBusinessContext('loyalty/extras:patch', _PATCH)
