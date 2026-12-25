export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
/**
 * TEAM-5 — one shift on the saved roster: mark someone absent or undo it, copy a shift onto later weeks' drafts. The
 * owner, or a manager the owner lets edit the roster, never for the manager's own shifts. An open shift for the gap stays the owner's, as open shifts are.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { addToDrafts, setAbsent } from '@/lib/staff/shift-actions'
import { syncNotices } from '@/lib/staff/notices-store'
import { checkSite } from '@/lib/staff/sites'
import { deny, isOwn, logTeamUse, OWN_RECORD, OWNER_ONLY, routeGate } from '@/lib/staff/team-actor'

const YMD = z.string().regex(/^\d{4}-\d{2}-\d{2}$/), Id = z.string().min(1).max(80)
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('absent'), week_start: YMD, shift_id: Id, staff_id: Id, reason: z.string().trim().min(1).max(120), open: z.boolean().optional() }),
  z.object({ action: z.literal('back'), week_start: YMD, shift_id: Id, staff_id: Id }),
  z.object({ action: z.literal('later'), outlet_id: z.string().nullish(), shifts: z.array(z.unknown()).min(1).max(60) }),
])
async function _POST(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, by = { user_id: g.actor.userId, name: g.actor.name }, bad = (r: { error: string; status: number }) => NextResponse.json({ error: r.error }, { status: r.status })
  if (b.action === 'absent' && b.open && g.actor.kind !== 'owner') return deny(OWNER_ONLY)
  if ((b.action === 'absent' || b.action === 'back') && isOwn(g.actor, b.staff_id)) return deny(OWN_RECORD)
  const site = b.action === 'later' ? await checkSite(g.bid, b.outlet_id) : null
  if (site === undefined) return deny('That site is not one of yours.', 404)
  { const refused = await logTeamUse(g.actor, 'edit_roster', b.action === 'absent' ? 'Marked someone absent on the roster' : b.action === 'back' ? 'Undid an absence on the roster' : 'Copied shifts onto later weeks', { type: 'pos_rosters' }); if (refused) return refused }
  if (b.action === 'later') return NextResponse.json(await addToDrafts(g.bid, b.shifts, site, by))
  const r = await setAbsent(g.bid, b.week_start, b.shift_id, b.staff_id, b.action === 'absent' ? b.reason : null, by, b.action === 'absent' && b.open === true)
  if (!r.ok) return bad(r)
  try { await syncNotices(g.bid) } catch (e) { console.error('[roster/shift] notice sync failed:', e instanceof Error ? e.message : String(e)) }   // TEAM-8 — whoever it touches is told now, not at the next sweep
  return NextResponse.json(r)
}
export const POST = withErrorCapture('staff/roster/shift', _POST)
