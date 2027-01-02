export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { closeShift, openShift, readShift, soldItems } from '@/lib/canopy/shift'

/** CANOPY-SHIFT-1 — GET is the day as it stands (?items=1: what sold on it); POST opens or closes it and answers with the day afterwards. */
const Body = z.discriminatedUnion('op', [
  z.object({ op: z.literal('open') }),
  z.object({ op: z.literal('close'), note: z.string().max(1000).default(''), leave_bills: z.boolean().default(false) }),
])

const Query = z.object({ items: z.literal('1').optional() })
async function _GET(req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  if (q.data.items === '1') return NextResponse.json({ items: await soldItems(supabase, businessId, await resolveBusinessTimezone(businessId)) })
  return NextResponse.json(await readShift(supabase, businessId))
}

async function _POST(req: Request, _c: unknown, { supabase, businessId, userId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, tz = await resolveBusinessTimezone(businessId)
  const r = b.op === 'open' ? await openShift(supabase, businessId, userId, tz) : await closeShift(supabase, businessId, userId, tz, b)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json(await readShift(supabase, businessId))
}

export const GET = withBusinessContext('canopy/shift', _GET)
export const POST = withBusinessContext('canopy/shift', _POST)
