export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — the owner opens a signed document: the words, the signature, when, and the fingerprint it was signed against. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { teamGate } from '@/lib/staff/team-actor'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { loadOnboarding, PAGE_HEADERS, signedPage } from '@/lib/staff/onboarding-store'

const Query = z.object({ pack: z.string(), doc: z.string() }).passthrough()
async function _GET(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const bid = g.actor.businessId, pack = (await loadOnboarding(bid)).packs[qp.params.get('pack') ?? '']
  if (!pack) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const r = await signedPage(bid, pack, qp.params.get('doc') ?? '', await resolveBusinessTimezone(bid))
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : new Response(r.html, { headers: PAGE_HEADERS })
}
export const GET = withErrorCapture('staff/onboarding/signed', _GET)
