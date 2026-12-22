export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { askOwnerAbout, loadRewardCalendar } from '@/lib/loyalty/reward-calendar-store'

// STEAL-1 P2 — proposes only. POST writes one pending decision; the owner approves it in Decisions.
const AskBody = z.object({ key: z.string().min(1).max(200) }).strict()

async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  return NextResponse.json(await loadRewardCalendar(businessId))
}

async function _POST(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const parsed = await validateBody(req, AskBody)
  if ('error' in parsed) return parsed.error
  const made = await askOwnerAbout(businessId, parsed.data.key)
  if (!made) return NextResponse.json({ error: 'That suggestion no longer applies. Refresh to see the current ones.' }, { status: 409 })
  return NextResponse.json({ decision_id: made.id, existing: made.existing })
}

export const GET = withBusinessContext('loyalty/reward-calendar:get', _GET)
export const POST = withBusinessContext('loyalty/reward-calendar:post', _POST)
