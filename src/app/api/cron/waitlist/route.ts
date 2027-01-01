export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120
/** MS-BOOK (M199) — every 5 minutes: offers nobody answered end, and where the owner chose "send by itself" the next party that fits is texted. */
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { sweepAll } from '@/lib/bookings/waitlist'

async function _GET(req: Request) {
  const denied = verifyCronAuth(req); if (denied) return denied
  const r = await sweepAll(); return NextResponse.json({ ok: r.failed === 0, ...r }, { status: r.failed ? 500 : 200 })
}
export const GET = withErrorCapture('cron/waitlist', _GET)
