export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — a staff member's handbook: the pages that are on, what they have read, and papers asked of them. Never anyone else's. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { askLabel, isBrought, pagesFor } from '@/lib/staff/handbook'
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
  const parsed = await validateBody(req, z.object({ id: z.string(), v: z.number().int().min(1) }))
  if ('error' in parsed) return parsed.error
  const { id, v } = parsed.data
  const err = await changeHandbook(me.business_id, h => {
    const p = h.pages.find(x => x.id === id && x.on)
    if (!p) return 'That page is no longer in the handbook.'
    // The words moved while they were reading, so what they read is not what is there now.
    if (p.v !== v) return 'This page has just changed. Read it again, then tick it.'
    return { ...h, read: { ...h.read, [id]: { ...h.read[id], [me.staff_member_id]: { v, at: new Date().toISOString() } } } }
  })
  return err ? NextResponse.json({ error: err }, { status: 409 }) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/portal/handbook', _GET)
export const POST = withErrorCapture('staff/portal/handbook', _POST)
