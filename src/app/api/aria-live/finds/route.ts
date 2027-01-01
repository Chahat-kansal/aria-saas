export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { ownerRoute } from '@/lib/staff/team-actor'
import { loadFinds, loadHappened } from '@/lib/aria-live/finds'

/** ARIA-LIVE-1 — GET: what Aria found that needs the owner, each with its fix. ?since= : only what has just happened (sales, orders, people in and out). Owner only. */
const Query = z.object({ since: z.string().max(40).optional() }).passthrough()
async function _GET(req: Request) {
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const since = q.params.get('since')
  return NextResponse.json(since !== null ? await loadHappened(own.bid, since === 'now' ? null : since) : await loadFinds(own.bid))
}
export const GET = withErrorCapture('aria-live/finds', _GET)
