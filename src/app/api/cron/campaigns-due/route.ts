export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** SCHEDULED-SEND-1 — every 5 minutes (vercel.json): campaigns whose approved time has come. See lib/marketing/campaign-send.ts. */
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { sendDueCampaigns } from '@/lib/marketing/campaign-send'
import { SEND_MS } from '@/lib/marketing/reach'

async function _GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const r = await sendDueCampaigns(Date.now() + SEND_MS)
  return NextResponse.json({ ok: r.errors.length === 0, ...r }, { status: r.errors.length ? 500 : 200 })
}

export const GET = withErrorCapture('cron/campaigns-due', _GET)
