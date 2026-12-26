export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { ownerRoute } from '@/lib/staff/team-actor'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { syncNotices } from '@/lib/staff/notices-store'
import { decideRequest } from '@/lib/staff/shift-requests-store'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — an approve/decline decision. The handler keeps its own 'status must be approved or declined'.
const SwapDecisionBody = z.object({
  status: z.string().nullish(),
}).passthrough()

// TEAM-1 — the owner's yes or no to a swap, an offered shift or a claim on an open one. Yes moves the roster in the same step.
async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid } = g

  const parsed = await validateOptionalBody(req, SwapDecisionBody)
  if ('error' in parsed) return parsed.error
  const status = String(parsed.data.status ?? '')
  if (!['approved', 'declined'].includes(status)) {
    return NextResponse.json({ error: 'status must be approved or declined' }, { status: 400 })
  }
  const r = await decideRequest(bid, params.id, status === 'approved')
  if (r.ok) { try { await syncNotices(bid) } catch (e) { console.error('[staff/swap] notice sync failed:', e instanceof Error ? e.message : String(e)) } }   // TEAM-8 — the answer reaches them now
  return r.ok ? NextResponse.json({ ok: true, published: r.published ?? null }) : NextResponse.json({ error: r.error }, { status: r.status })
}

export const PATCH = withErrorCapture('staff/swap/[id]', _PATCH)
