export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 300
/** TEAM-5 — nightly (dispatcher h01): repeating patterns the owner set, filled four weeks ahead as drafts. A published week is never touched and nobody is told anything. */
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { keepPatternsFilled } from '@/lib/staff/roster-pattern-store'

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  try { const r = await keepPatternsFilled(); return NextResponse.json({ ok: !r.failed.length, ...r }, { status: r.failed.length ? 500 : 200 }) }
  catch (e) { return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 }) }
}
