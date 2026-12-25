export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — a staff member's handbook: the pages that are on, what they have read, and papers asked of them. Never anyone else's. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { askLabel, isBrought, markRead, pagesFor } from '@/lib/staff/handbook'
import { changeHandbook, loadHandbook } from '@/lib/staff/handbook-store'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { loadStaffDocs } from '@/lib/staff/staff-docs'

const out = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return out()
  const [h, docs] = await Promise.all([loadHandbook(me.business_id), loadStaffDocs(me.business_id, me.staff_member_id)])
  return NextResponse.json({ pages: pagesFor(h, me.staff_member_id), asks: h.asks.filter(a => a.staff_id === me.staff_member_id && !a.cancelled && !isBrought(a, docs)).map(a => ({ id: a.id, what: askLabel(a), asked_at: a.asked_at })) })
}
async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return out()
  const parsed = await validateBody(req, z.object({ id: z.string(), v: z.number().int().min(1), hash: z.string().max(64).nullish() }))
  if ('error' in parsed) return parsed.error
  const { id, v, hash } = parsed.data
  const err = await changeHandbook(me.business_id, h => markRead(h, id, me.staff_member_id, { v, hash: hash ?? undefined }, new Date().toISOString()))
  return err ? NextResponse.json({ error: err }, { status: 409 }) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/portal/handbook', _GET)
export const POST = withErrorCapture('staff/portal/handbook', _POST)
