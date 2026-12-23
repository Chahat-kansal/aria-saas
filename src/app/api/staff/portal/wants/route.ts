export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-2 — the hours a week I want. My own answer only; what my manager settled on is shown to me too. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { saveWants } from '@/lib/staff/hours-wanted-store'
import { readWants } from '@/lib/staff/hours-wanted'
import { readOwnFields } from '@/lib/staff/own-fields'
import { resolvePortalIdentity } from '@/lib/staff/portal'

const v = z.union([z.number(), z.string(), z.null()])
async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json(readWants(await readOwnFields(me.business_id, me.staff_member_id)))
}
async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, z.object({ min: v, max: v, shifts: v }))
  if ('error' in parsed) return parsed.error
  const err = await saveWants(me.business_id, me.staff_member_id, 'person', parsed.data)
  return err ? NextResponse.json({ error: err }, { status: 400 }) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/portal/wants', _GET)
export const POST = withErrorCapture('staff/portal/wants', _POST)
