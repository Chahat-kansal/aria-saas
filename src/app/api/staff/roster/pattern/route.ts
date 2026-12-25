export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
/** TEAM-5 — one person's repeating weeks. GET ?staff_id reads it. POST saves it and fills weeks nobody has been shown; clear takes it away. The owner, or a manager who may edit the roster, never their own. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { logAuditEvent } from '@/lib/audit'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { readOwnFields } from '@/lib/staff/own-fields'
import { checkPattern, readPattern } from '@/lib/staff/roster-pattern'
import { fillPattern, patternsOn, savePattern, setPatternsOn } from '@/lib/staff/roster-pattern-store'
import { checkSite } from '@/lib/staff/sites'
import { deny, isOwn, logTeamUse, OWN_RECORD, OWNER_ONLY, routeGate } from '@/lib/staff/team-actor'

async function _GET(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, z.object({ staff_id: z.string().min(1).max(40) }).passthrough())
  if ('error' in qp) return qp.error
  const [own, auto] = await Promise.all([readOwnFields(g.bid, String(qp.params.get('staff_id'))), patternsOn(g.bid)])
  return NextResponse.json({ pattern: readPattern(own), auto, owner: g.actor.kind === 'owner' })
}
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), staff_id: z.string().min(1).max(40), pattern: z.unknown(), weeks_ahead: z.number().int().min(1).max(12) }),
  /** TEAM-7 — fill the weeks ahead again, as the pattern stands. Weeks it has filled once are left alone, so a shift the owner took off stays off. */
  z.object({ action: z.literal('fill'), staff_id: z.string().min(1).max(40), weeks_ahead: z.number().int().min(1).max(12) }),
  z.object({ action: z.literal('auto'), on: z.boolean() }),
  z.object({ action: z.literal('clear'), staff_id: z.string().min(1).max(40) }),
])
async function _POST(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (b.action === 'auto') {
    if (g.actor.kind !== 'owner') return deny(OWNER_ONLY)
    // It puts shifts on weeks without the owner looking, so the change is on the record first.
    const logged = await logAuditEvent(supabaseAdmin, { businessId: g.bid, userId: g.actor.userId, action: 'team.auto_roster_changed', resourceType: 'roster_patterns', request: req, metadata: { patterns_on: b.on } })
    if (logged.error) return NextResponse.json({ error: 'This could not be recorded, so it was not done. Try again.' }, { status: 500 })
    await setPatternsOn(g.bid, b.on)
    return NextResponse.json({ ok: true, auto: b.on })
  }
  const by = { user_id: g.actor.userId, name: `${g.actor.name} (repeating pattern)` }, fail = (error: string, status = 400) => NextResponse.json({ error }, { status })
  if (isOwn(g.actor, b.staff_id)) return deny(OWN_RECORD)
  const was = readPattern(await readOwnFields(g.bid, b.staff_id))
  if (b.action === 'fill') {
    if (!was) return fail('There is no pattern to fill from yet. Save one first.', 409)
    const refused = await logTeamUse(g.actor, 'edit_roster', 'Filled the weeks ahead from a repeating pattern', { type: 'staff_members', id: b.staff_id }); if (refused) return refused
    return NextResponse.json({ ok: true, ...(await fillPattern(g.bid, b.staff_id, was, { weeks: b.weeks_ahead, by, onlyNew: true })) })
  }
  const next = b.action === 'save' ? checkPattern(b.pattern) : null
  if (next && 'error' in next) return fail(next.error)
  if (!next && !was) return NextResponse.json({ ok: true, weeks: [] })
  if (next && (await checkSite(g.bid, next.pattern.outlet_id)) === undefined) return fail('That site is not one of yours.', 404)
  { const refused = await logTeamUse(g.actor, 'edit_roster', next ? 'Saved a repeating pattern' : 'Took away a repeating pattern', { type: 'staff_members', id: b.staff_id }); if (refused) return refused }
  const p = next ? { ...next.pattern, filled_to: null } : null, err = await savePattern(g.bid, b.staff_id, p)
  if (err) return fail(err, 409)
  // Moving to another site, or taking the pattern away: its untouched shifts come off the weeks it had filled.
  const cleared = was && (!p || was.outlet_id !== p.outlet_id) ? await fillPattern(g.bid, b.staff_id, was, { weeks: 13, by, clearing: true }) : null
  const report = p ? await fillPattern(g.bid, b.staff_id, p, { weeks: (b as { weeks_ahead: number }).weeks_ahead, by }) : cleared!
  return NextResponse.json({ ok: true, ...report })
}
export const GET = withErrorCapture('staff/roster/pattern', _GET)
export const POST = withErrorCapture('staff/roster/pattern', _POST)
