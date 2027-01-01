export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { recordHandOver } from '@/lib/licence/age-store'

const Body = z.object({ result: z.string(), reason: z.string().nullish(), note: z.string().max(400).nullish() }).passthrough()
type Params = { params: Promise<{ id: string }> | { id: string } }

/** M222 — staff: ID checked, or refused and why. */
async function _POST(req: Request, { params }: Params, { userId, businessId }: BusinessContext) {
  const { id } = 'then' in params ? await params : params
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const r = await recordHandOver(businessId, id, parsed.data, { performedBy: userId, by: null })
  return r.ok ? NextResponse.json({ ok: true, hand: r.hand }) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const POST = withBusinessContext('pos/online-orders/[id]/age', _POST)
