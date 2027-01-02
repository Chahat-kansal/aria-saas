export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120
/** MS-WATCH (M96) — every 5 minutes: the sales push, for owners who turned it on. Nothing for anybody else. */
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { tellAll } from '@/lib/owner-app/live-sales'

async function _GET(req: Request) {
  const denied = verifyCronAuth(req); if (denied) return denied
  const r = await tellAll(); return NextResponse.json({ ok: r.failed === 0, ...r }, { status: r.failed ? 500 : 200 })
}
export const GET = withErrorCapture('cron/live-sales', _GET)
