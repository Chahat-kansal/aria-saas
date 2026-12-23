export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-2 — my policies, first days, unfinished paperwork and signed copies. The server finds the person from their login. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { todayFor } from '@/lib/staff/onboarding-store'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { myPapers, readPolicy, tickFirstDay } from '@/lib/staff/team-papers-store'

async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json(await myPapers(me.business_id, me.staff_member_id, await todayFor(me.business_id)))
}
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read'), id: z.string().uuid(), hash: z.string().regex(/^[0-9a-f]{64}$/) }),
  z.object({ action: z.literal('tick'), id: z.string().max(40), done: z.boolean() }),
])
async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, x = [me.business_id, me.staff_member_id] as const
  const err = b.action === 'read' ? await readPolicy(...x, b.id, b.hash) : await tickFirstDay(...x, b.id, b.done, await todayFor(me.business_id))
  return err ? NextResponse.json({ error: err }, { status: 409 }) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/portal/papers', _GET)
export const POST = withErrorCapture('staff/portal/papers', _POST)
