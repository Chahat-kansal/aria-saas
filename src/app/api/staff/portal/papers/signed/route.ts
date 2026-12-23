export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-2 — a person opens their own copy of something they signed. Someone else's paperwork is "not found", whoever asks. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { loadOnboarding, PAGE_HEADERS, signedPage } from '@/lib/staff/onboarding-store'
import { resolvePortalIdentity } from '@/lib/staff/portal'

const Query = z.object({ pack: z.string(), doc: z.string() }).passthrough()
async function _GET(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const pack = (await loadOnboarding(me.business_id)).packs[qp.params.get('pack') ?? '']
  if (!pack || pack.staff_member_id !== me.staff_member_id) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const r = await signedPage(me.business_id, pack, qp.params.get('doc') ?? '', await resolveBusinessTimezone(me.business_id))
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : new Response(r.html, { headers: PAGE_HEADERS })
}
export const GET = withErrorCapture('staff/portal/papers/signed', _GET)
