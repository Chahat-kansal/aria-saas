export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-BOOK (M198) — the guest came back without paying their deposit and presses Pay again. It opens Stripe's page; only Stripe's own message confirms anything. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { clientIp, rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { giveUp, payAgain } from '@/lib/bookings/deposit-pay'

async function _POST(req: Request) {
  const rl = await rateLimit(`booking-deposit:${clientIp(req)}`, 20, 900, { failClosed: false }); if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const parsed = await validateBody(req, z.object({ token: z.string().min(8).max(100), give_up: z.boolean().optional() })); if ('error' in parsed) return parsed.error
  if (parsed.data.give_up) { const g = await giveUp(parsed.data.token); return 'ok' in g ? NextResponse.json(g) : NextResponse.json({ error: g.error }, { status: g.status }) }
  const r = await payAgain(parsed.data.token); return 'url' in r ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const POST = withErrorCapture('public/booking-deposit', _POST)
