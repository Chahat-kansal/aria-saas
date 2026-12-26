export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-8 (bar 16) — the manager looked at "something is wrong" and keeps the hours as they are, with a reason the person reads. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { deny, isOwn, logTeamUse, OWN_RECORD, routeGate } from '@/lib/staff/team-actor'
import { keepHours } from '@/lib/staff/hours-claims'
import { noticeNow } from '@/lib/staff/notices-store'

const Body = z.object({ reason: z.string().max(400) }).passthrough()

async function _POST(req: Request, { params }: { params: { id: string } }) {
  const g = await routeGate('approve_timesheets')
  if ('denied' in g) return g.denied
  const { db, user, bid, actor } = g
  const { data: sheet, error } = await db.from('pos_timesheets').select('id,staff_member_id,staff_name').eq('id', params.id).eq('business_id', bid).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!sheet) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (isOwn(actor, sheet.staff_member_id as string | null)) return deny(OWN_RECORD)
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  { const refused = await logTeamUse(actor, 'approve_timesheets', `Kept the hours of ${String(sheet.staff_name ?? 'a staff member')} as they were`, { type: 'pos_timesheets', id: params.id }); if (refused) return refused }
  const err = await keepHours(bid, params.id, { id: user.id, name: actor.kind === 'manager' ? actor.name : null }, parsed.data.reason)
  if (err) return NextResponse.json({ error: err }, { status: 409 })
  await noticeNow(bid)
  return NextResponse.json({ ok: true })
}
export const POST = withErrorCapture('staff/timesheets/[id]/keep', _POST)
