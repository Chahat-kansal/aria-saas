export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-5 — each person's staff app, till and stock app access on one list. Owner only.
 * TEAM-8 — POST { staff_id, do: 'off' | 'on' } switches one person's staff app, the same as the switch on their page (staff/[id]/access). */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, zId } from '@/lib/api/validate'
import { setAppAccess } from '@/lib/staff/app-access'
import { loadLogins } from '@/lib/staff/logins'
import { ownerRoute } from '@/lib/staff/team-actor'

async function _GET() {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  return NextResponse.json({ logins: await loadLogins(g.bid) })
}
const Body = z.object({ staff_id: zId, do: z.enum(['off', 'on']) })
async function _POST(req: Request) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const r = await setAppAccess(g.bid, String(parsed.data.staff_id), parsed.data.do === 'on')
  return r.ok ? NextResponse.json({ ok: true, portal_enabled: r.on }) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const GET = withErrorCapture('staff/logins', _GET)
export const POST = withErrorCapture('staff/logins', _POST)
