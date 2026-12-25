export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-2 — recipes in the staff app, once the owner opens them. GET: how to make each one and where I am up to. POST: "I can make this", which asks the owner to watch. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { noticeNow } from '@/lib/staff/notices-store'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { askSignOff, loadPapers, recipesFor } from '@/lib/staff/team-papers-store'

async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const on = (await loadPapers(me.business_id)).recipes_on
  return NextResponse.json({ on, recipes: on ? await recipesFor(me.business_id, me.staff_member_id) : [] })
}
const Body = z.object({ recipe_id: z.string().uuid() })
async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const err = await askSignOff(me.business_id, me.staff_member_id, parsed.data.recipe_id)
  if (err) return NextResponse.json({ error: err }, { status: 409 })
  await noticeNow(me.business_id)
  return NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/portal/recipes', _GET)
export const POST = withErrorCapture('staff/portal/recipes', _POST)
