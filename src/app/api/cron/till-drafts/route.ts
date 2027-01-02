export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { runTillDrafts } from '@/lib/social/till-draft-store'

/** M204 — once a day, in the morning in Australia: one draft at most for each shop, waiting for its owner. Nothing is posted. */
async function _GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const done = await runTillDrafts()
  return NextResponse.json({ ok: done.failed === 0, ...done }, { status: done.failed ? 500 : 200 })
}
export const GET = withErrorCapture('cron/till-drafts', _GET)
