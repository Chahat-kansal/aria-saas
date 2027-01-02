export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120
/** MS-WATCH (M96) — every 5 minutes: the sales push, for owners who turned it on. Nothing for anybody else. */
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { tellAll } from '@/lib/owner-app/live-sales'
import { wakeAll } from '@/lib/owner-app/rest-data'

async function _GET(req: Request) {
  const denied = verifyCronAuth(req); if (denied) return denied
  // ARIA-PHONE-7 — and who is clocked off: one never holds up the other
  const [r, w] = await Promise.all([tellAll(), wakeAll().catch(e => { console.error('[rest] run:', (e as Error).message); return { off_duty: 0, woken: 0, failed: 1 } })])
  return NextResponse.json({ ok: r.failed + w.failed === 0, ...r, rest: w }, { status: r.failed + w.failed ? 500 : 200 })
}
export const GET = withErrorCapture('cron/live-sales', _GET)
