export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** M94 — ?business_id=&days=30&source=bank&outlet=: money in and out. The owner, or a manager the owner lets see reports. No model. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { maySeeReports, resolveMembership } from '@/lib/access/membership'
import { loadFeed } from '@/lib/money/feed'
import type { FeedSource } from '@/lib/money/feed-shape'

const Query = z.object({ business_id: z.string().optional(), days: z.coerce.number().int().min(1).max(92).optional(), source: z.enum(['sales', 'refunds', 'cash', 'expenses', 'bills', 'wages', 'bank']).optional(), outlet: z.string().uuid().optional() })

async function _GET(req: Request) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const c = await ownerRouteContext(q.params.get('business_id'))
  if (!c.ok) return c.res
  if (!maySeeReports(await resolveMembership(c.userId, c.businessId))) return NextResponse.json({ error: 'Only the owner, or a manager who may see reports, can see this.' }, { status: 403 })
  return NextResponse.json(await loadFeed(c.businessId, { days: Number(q.params.get('days') ?? 30), source: (q.params.get('source') as FeedSource | null) || null, outlet: q.params.get('outlet') || null }))
}
export const GET = withErrorCapture('money/feed', _GET)
