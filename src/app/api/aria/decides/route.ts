export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** M16 — which of the things Aria can decide by itself are on for this business. The list itself is src/lib/aria/decides.ts. Reads only, owner only. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ownerRoute } from '@/lib/staff/team-actor'
import { decidesNow } from '@/lib/aria/decides-load'

async function _GET() {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  return NextResponse.json({ now: await decidesNow(g.bid) })
}
export const GET = withErrorCapture('aria/decides', _GET)
