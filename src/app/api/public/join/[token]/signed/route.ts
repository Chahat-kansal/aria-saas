export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — the new starter's own copy of what they signed, while their link works. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { clientIp, rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { packFromToken, PAGE_HEADERS, signedPage } from '@/lib/staff/onboarding-store'

const Query = z.object({ doc: z.string() }).passthrough()
async function _GET(req: Request, { params }: { params: Promise<{ token: string }> | { token: string } }) {
  const rl = await rateLimit('join:' + clientIp(req), 120, 900, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const a = await packFromToken((await params).token)
  if (!a) return NextResponse.json({ error: 'This link no longer works. Ask your employer for a new one.' }, { status: 404 })
  const r = await signedPage(a.bid, a.pack, qp.params.get('doc') ?? '', await resolveBusinessTimezone(a.bid))
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : new Response(r.html, { headers: PAGE_HEADERS })
}
export const GET = withErrorCapture('public/join/signed', _GET)
