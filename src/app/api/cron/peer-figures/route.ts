export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300
/** BEAT-THEM-1 — once a week (dispatch/h02): works out again the figures of the shops whose owner said yes to being compared. */
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { refreshSharing } from '@/lib/aria/similar/peers'

export async function GET(req: Request) {
  const denied = verifyCronAuth(req); if (denied) return denied
  try { const r = await refreshSharing(); return NextResponse.json({ ok: r.failed === 0, ...r }, { status: r.failed && !r.shops ? 500 : 200 }) } catch (e) { console.error('[peer-figures]', (e as Error).message); return NextResponse.json({ error: 'failed' }, { status: 500 }) }
}
