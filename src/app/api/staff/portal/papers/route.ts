export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-2 — what I still have to read, my first days, unfinished paperwork and signed copies. The server finds the person from their login. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { todayFor } from '@/lib/staff/onboarding-store'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { myPapers, tickFirstDay } from '@/lib/staff/team-papers-store'

async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json(await myPapers(me.business_id, me.staff_member_id, await todayFor(me.business_id)))
}
const Body = z.object({ action: z.literal('tick'), id: z.string().max(40), done: z.boolean() })
async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  const err = await tickFirstDay(me.business_id, me.staff_member_id, b.id, b.done, await todayFor(me.business_id))
  return err ? NextResponse.json({ error: err }, { status: 409 }) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/portal/papers', _GET)
export const POST = withErrorCapture('staff/portal/papers', _POST)
