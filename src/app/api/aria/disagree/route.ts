export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { readDisagreements, settle } from '@/lib/aria/disagree'

/** S8c — where two parts of Aria do not agree, and the owner's answer. Owner only: settling can put a money card away. */
export const GET = withBusinessContext('aria/disagree', async (_req, _ctx, { businessId }) => NextResponse.json(await readDisagreements(businessId)))
export const POST = withBusinessContext('aria/disagree', async (req, _ctx, { businessId, userId }) => {
  const b = await validateBody(req, z.object({ key: z.string().min(1).max(2000), keep: z.string().min(1).max(200) }))
  if ('error' in b) return b.error
  const r = await settle(businessId, userId, b.data.key, b.data.keep)
  return r.ok ? NextResponse.json({ ...r, ...(await readDisagreements(businessId)) }) : NextResponse.json({ error: r.error }, { status: r.status })
})
