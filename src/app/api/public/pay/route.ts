export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-MONEY (M100) — "Pay by card" on a stand-alone payment link. Starts Stripe's page; marks nothing. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { clientIp, rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { startLinkPayment } from '@/lib/payments/pay'

async function _POST(req: Request) {
  const rl = await rateLimit('link-pay:' + clientIp(req), 20, 600, { failClosed: false }); if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const parsed = await validateBody(req, z.object({ token: z.string().min(1).max(200) })); if ('error' in parsed) return parsed.error
  const r = await startLinkPayment(parsed.data.token)
  return 'url' in r ? NextResponse.json({ url: r.url }) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const POST = withErrorCapture('public/pay', _POST)
