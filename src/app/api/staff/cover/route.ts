export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { ownerRoute } from '@/lib/staff/team-actor'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { whoCanCover, findGap } from '@/lib/staff/cover'
import { loadPending, savePending } from '@/lib/staff/roster-pending'
import { editWeek } from '@/lib/staff/roster-store'
import { summariseRoster } from '@/lib/staff/roster'
import { syncNotices } from '@/lib/staff/notices-store'
import { fillOpenShift, loadPicture, openShiftRows, reassignShift } from '@/lib/staff/shift-requests-store'
import { z } from 'zod'
import { validateBody, validateQuery, zId } from '@/lib/api/validate'

const RouteQuery = z.object({ shift_id: z.string().optional() }).passthrough()
const FillBody = z.object({ shift_id: zId, action: z.enum(['assign', 'open']), staff_id: zId.nullish() }).passthrough()

async function _GET(req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const { bid } = own
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const r = await whoCanCover(bid, qp.params.get('shift_id') ?? '')
  return r ? NextResponse.json(r) : NextResponse.json({ error: 'That shift is no longer there.' }, { status: 404 })
}

/** TEAM-8 — the person who lost or gained the shift sees it in their inbox now, not at the next sweep. */
const tell = async (bid: string) => { try { await syncNotices(bid) } catch (e) { console.error('[staff/cover] notice sync failed:', e instanceof Error ? e.message : String(e)) } }
/** The owner's own tap. assign = put this person on. open = take it off the roster and offer it to everyone who is free. No text or email is sent. */
async function _POST(req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const { bid } = own
  const parsed = await validateBody(req, FillBody)
  if ('error' in parsed) return parsed.error
  const id = String(parsed.data.shift_id), g = findGap(await loadPicture(bid), id)
  if (!g) return NextResponse.json({ error: 'That shift is no longer there.' }, { status: 404 })
  if (parsed.data.action === 'assign') {
    if (!parsed.data.staff_id) return NextResponse.json({ error: 'Pick who is taking it.' }, { status: 400 })
    const to = String(parsed.data.staff_id)
    const r = g.kind === 'open' ? await fillOpenShift(bid, id, to, false) : await reassignShift(bid, g.week_start, id, to, { from: g.from!.id, agreed: false })
    if (r.ok) await tell(bid)
    return r.ok ? NextResponse.json({ ok: true, name: r.name, published: r.published }) : NextResponse.json({ error: r.error }, { status: r.status })
  }
  if (g.kind === 'open') return NextResponse.json({ ok: true })
  const made = await openShiftRows(bid, [{ date: g.start.slice(0, 10), start: g.start.slice(11, 16), end: g.end.slice(11, 16), break_minutes: g.break_minutes, role: g.role, notes: null, outlet_id: g.outlet_id }])
  if (!made.ok) return NextResponse.json({ error: made.error }, { status: made.status })
  const tz = await resolveBusinessTimezone(bid)
  const off = await editWeek(supabaseAdmin, bid, g.week_start, tz, id, shifts => shifts.filter(s => s.id !== id), s => { const t = summariseRoster(s, { timezone: tz }); return { total_hours: t.total_hours, total_cost_cents: t.total_cost_cents } }, { user_id: own.user.id, name: 'Owner' })
  if (!off.ok) {
    const { error: undo } = await supabaseAdmin.from('staff_shifts').update({ status: 'cancelled' }).in('id', made.ids).eq('business_id', bid)
    if (undo) console.error('[staff/cover] the unused open shift could not be removed:', undo.message)
    return NextResponse.json({ error: off.error }, { status: off.status })
  }
  // The owner may have changes waiting on this week with their own copy of the shift: it goes from there too, or publishing would bring it back.
  try { const p = await loadPending(bid, off.outlet_id, g.week_start); if (p?.shifts.some(s => s.id === id)) await savePending(bid, off.outlet_id, g.week_start, { ...p, shifts: p.shifts.filter(s => s.id !== id) }) } catch (e) { console.error('[staff/cover] the waiting copy still has the shift:', e instanceof Error ? e.message : String(e)) }
  await tell(bid)
  return NextResponse.json({ ok: true, open_id: made.ids[0] })
}

export const GET = withErrorCapture('staff/cover', _GET)
export const POST = withErrorCapture('staff/cover', _POST)
