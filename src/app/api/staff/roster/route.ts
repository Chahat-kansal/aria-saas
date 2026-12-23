export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { hidePay, logTeamUse, routeGate } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { summariseRoster, hydrateShiftCosts } from '@/lib/staff/roster'
import { skippedNote, usableShifts } from '@/lib/staff/roster-shape'
import { existsMessage, readWeek, saveWeek, type SaveWeekResult } from '@/lib/staff/roster-store'
import { checkSite, loadSites } from '@/lib/staff/sites'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ week_start: z.string().optional(), outlet_id: z.string().optional() }).passthrough()

// M21 — one week's roster (its shifts and status). The handler keeps its own 'week_start required' and defaults.
const RosterBody = z.object({
  week_start: z.string().nullish(),
  outlet_id: zId.nullish(),
  shifts: z.array(z.unknown()).nullish(),
  status: z.string().nullish(),
  /** ROSTER-ONE — false = refuse (409) when the week already has a roster. Omitted = save over it, as before. */
  replace: z.boolean().nullish(),
}).passthrough()

async function _GET(req: Request) {
  // TEAM-3 — the owner as before, or a staff member the owner has let edit the roster. Wage costs are blanked without "see pay rates".
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied.status === 400 ? NextResponse.json({ roster: null, shifts: [], summary: { total_hours: 0, total_cost_cents: 0, by_day: {}, by_staff: {}, conflicts: [] } }) : g.denied
  const { db: supabase, bid, actor } = g

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const weekStart = searchParams.get('week_start')
  if (!weekStart) return NextResponse.json({ error: 'week_start required' }, { status: 400 })

  // ROSTER-ONE — readWeek copes with more than one outlet, turns every stored shift into the one shape the
  // grid draws, and counts the entries it cannot read so the page can say so.
  const timezone = await resolveBusinessTimezone(bid)
  // TEAM-3 — each site has its own week. None asked for = as before: the published one, else the default site's.
  const site = await checkSite(bid, searchParams.get('outlet_id'))
  if (site === undefined) return NextResponse.json({ error: 'That site is not one of yours.' }, { status: 404 })
  const [week, sites] = await Promise.all([readWeek(supabase, bid, weekStart, timezone, site), loadSites(bid)])
  const where = { outlet_id: week.outletId, sites: sites.length > 1 ? sites : [] }
  if (!week.row) {
    return NextResponse.json({ roster: null, shifts: [], summary: { total_hours: 0, total_cost_cents: 0, by_day: {}, by_staff: {}, conflicts: [] }, ...where })
  }
  return NextResponse.json(hidePay(actor, {
    ...where,
    roster: { ...week.row, shifts: week.shifts }, shifts: week.shifts, summary: summariseRoster(week.shifts, { timezone }),
    skipped: week.skipped, skipped_note: skippedNote(week.skipped),
  }))
}

async function _POST(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const { db: supabase, bid, actor } = g

  const parsed = await validateBody(req, RosterBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const weekStart = String(body.week_start ?? '')
  if (!weekStart) return NextResponse.json({ error: 'week_start required' }, { status: 400 })

  { const refused = await logTeamUse(actor, 'edit_roster', `Saved the roster for the week of ${weekStart}`, { type: 'pos_rosters' }); if (refused) return refused }
  const timezone = await resolveBusinessTimezone(bid)
  const { shifts: rawShifts, skipped } = usableShifts(body.shifts, timezone)
  if (skipped) return NextResponse.json({ error: `${skipped} of these shifts have no person or no valid start and end time. Fix them, then save.` }, { status: 400 })
  const site = await checkSite(bid, body.outlet_id ? String(body.outlet_id) : null)
  if (site === undefined) return NextResponse.json({ error: 'That site is not one of yours.' }, { status: 404 })
  const status = String(body.status ?? 'draft')
  const shifts = await hydrateShiftCosts(rawShifts, bid)
  const summary = summariseRoster(shifts, { timezone })

  // LIVE-REPAIR-4 C3 — a failed read must not fall through to a duplicate insert, and a failed write
  // answers 500 instead of { roster: null } with a 200.
  let saved: SaveWeekResult
  try {
    saved = await saveWeek(supabase, {
      businessId: bid, weekStart, timezone, shifts, totalHours: summary.total_hours, totalCostCents: summary.total_cost_cents,
      status, outletId: site, replace: body.replace !== false,
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the roster' }, { status: 500 })
  }
  if (!saved.ok) {
    return 'exists' in saved
      ? NextResponse.json({ error: existsMessage(saved.exists), code: 'roster_exists', exists: saved.exists }, { status: 409 })
      : NextResponse.json({ error: saved.error }, { status: 500 })
  }
  return NextResponse.json(hidePay(actor, { roster: saved.roster, shifts, summary }))
}

export const GET = withErrorCapture('staff/roster', _GET)
export const POST = withErrorCapture('staff/roster', _POST)
