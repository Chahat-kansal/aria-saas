export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

/** M180e — words about one item, from what it really sold. The owner, or a staff member drafting a post; a staff member is not told how many were sold. Saves nothing. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, zId } from '@/lib/api/validate'
import { rateLimit } from '@/lib/security/rate-limit'
import { suggestCaption } from '@/lib/social/caption'
import { requireOwner } from '@/lib/staff/owner-only'
import { resolvePortalIdentity } from '@/lib/staff/portal'

const Body = z.object({ product_id: zId, as: z.enum(['owner', 'staff']) })
async function _POST(req: Request) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  let bid: string
  if (parsed.data.as === 'staff') { const me = await resolvePortalIdentity(); if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 }); bid = me.business_id }
  else { const o = await requireOwner(); if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status }); bid = o.business_id }
  if (!(await rateLimit('caption:' + bid, 30, 86400, { failClosed: true })).allowed) return NextResponse.json({ error: 'That is a lot of suggestions for one day. Write your own words, or try again tomorrow.' }, { status: 429 })
  const r = await suggestCaption(bid, String(parsed.data.product_id))
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ caption: r.caption, dropped: r.dropped, ...(parsed.data.as === 'owner' ? { facts: r.facts } : {}) })
}
export const POST = withErrorCapture('social/caption', _POST)
