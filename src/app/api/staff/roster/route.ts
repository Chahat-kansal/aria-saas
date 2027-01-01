export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { hidePay, logTeamUse, routeGate, may } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { summariseRoster, hydrateShiftCosts } from '@/lib/staff/roster'
import { skippedNote, usableShifts } from '@/lib/staff/roster-shape'
import { setBuildOpenings } from '@/lib/staff/build-openings'
import { existsMessage, lockedTotals, readWeek, readWorkingWeek, saveWeek, type SaveWeekResult } from '@/lib/staff/roster-store'
import { savePending } from '@/lib/staff/roster-pending'
import { mondayOf } from '@/lib/staff/schedule-week'
import { checkSite, loadSites, shiftsElsewhere } from '@/lib/staff/sites'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ week_start: z.string().optional(), outlet_id: z.string().optional(), view: z.string().optional() }).passthrough()

// M21 — one week's roster (its shifts and status). The handler keeps its own 'week_start required' and defaults.
const RosterBody = z.object({
  week_start: z.string().nullish(),
  outlet_id: zId.nullish(),
  shifts: z.array(z.unknown()).nullish(),
  status: z.string().nullish(),
  /** ROSTER-ONE — false = refuse (409) when the week already has a roster. Omitted = save over it, as before. */
  replace: z.boolean().nullish(),
  /** TEAM-5 — true with status draft = take a published week back from staff. Otherwise it keeps showing and the changes wait. */
  hide: z.boolean().nullish(),
  /**
   * TEAM-7 — the week as this page loaded it (or last saved it). The save is then put together shift by shift with whatever anyone else
   * saved meanwhile. A page that does not send it (one opened before this existed) may add and change shifts, never take one off.
   */
  base: z.array(z.unknown()).nullish(),
}).passthrough()

/** TEAM-5 — the reason on a shift can say who costs less, so it goes only to someone who may see pay. */
const hideWhy = <T extends { why?: string | null }>(ok: boolean, xs: T[]): T[] => (ok ? xs : xs.map(({ why: _w, ...s }) => s as T))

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
  const [week, sites] = await Promise.all([
    // ?view=published = what staff can see (the wall print). Otherwise the owner's own copy, waiting changes included.
    searchParams.get('view') === 'published' ? readWeek(supabase, bid, weekStart, timezone, site).then(w => ({ ...w, waiting: null })) : readWorkingWeek(supabase, bid, weekStart, timezone, site), loadSites(bid)])
  const where = { outlet_id: week.outletId, sites: sites.length > 1 ? sites : [] }
  if (!week.row) {
    return NextResponse.json({ roster: null, shifts: [], summary: { total_hours: 0, total_cost_cents: 0, by_day: {}, by_staff: {}, conflicts: [] }, ...where })
  }
  return NextResponse.json(hidePay(actor, {
    ...where, published: week.published, waiting: week.waiting,
    roster: { ...week.row, shifts: hideWhy(may(actor, 'see_pay_rates'), week.shifts) }, shifts: hideWhy(may(actor, 'see_pay_rates'), week.shifts), summary: lockedTotals(summariseRoster(week.shifts, { timezone }), week),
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
  // TEAM-7 — priced as a week, so hours past 38 cost overtime here as they do in the pay run. A published shift at another site counts.
  let away: Awaited<ReturnType<typeof shiftsElsewhere>> = []
  try { if (site) away = (await shiftsElsewhere(bid, mondayOf(weekStart), timezone, site)).filter(s => s.published) } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the roster' }, { status: 500 }) }
  const shifts = await hydrateShiftCosts(rawShifts, bid, undefined, [...rawShifts, ...away])
  const summary = summariseRoster(shifts, { timezone })

  // LIVE-REPAIR-4 C3 — a failed read must not fall through to a duplicate insert, and a failed write
  // answers 500 instead of { roster: null } with a 200.
  let saved: SaveWeekResult
  try {
    saved = await saveWeek(supabase, {
      businessId: bid, weekStart, timezone, shifts, totalHours: summary.total_hours, totalCostCents: summary.total_cost_cents,
      status, outletId: site, replace: body.replace !== false, hide: body.hide === true, by: { user_id: actor.userId, name: actor.name },
      guarded: true, base: Array.isArray(body.base) ? usableShifts(body.base, timezone).shifts : undefined,
      totals: s => { const t = summariseRoster(s, { timezone }); return { total_hours: t.total_hours, total_cost_cents: t.total_cost_cents } },
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the roster' }, { status: 500 })
  }
  if (!saved.ok) {
    // TEAM-7 — this page was behind the saved week and could not say what it meant to take off. Nothing was written.
    if ('stale' in saved && saved.stale) return NextResponse.json({ error: saved.error, code: 'roster_changed', stale: saved.stale }, { status: 409 })
    return 'exists' in saved
      ? NextResponse.json({ error: existsMessage(saved.exists), code: 'roster_exists', exists: saved.exists }, { status: 409 })
      : NextResponse.json({ error: saved.error }, { status: 500 })
  }
  // TEAM-7 — when somebody else changed the week meanwhile, what was saved is not what this page sent: the page gets the week as saved,
  // and is told in plain words what was kept and what could not be saved. Otherwise the answer is exactly as before.
  const m = saved.merged, out = m ? usableShifts(saved.roster.shifts, timezone).shifts : shifts
  const notice = m ? [...m.clashes.map(c => c.text), m.others ? `${m.others} ${m.others === 1 ? 'change' : 'changes'} someone else made while this page was open ${m.others === 1 ? 'was' : 'were'} kept.` : ''].filter(Boolean).join(' ') : null
  return NextResponse.json(hidePay(actor, { roster: may(actor, 'see_pay_rates') ? saved.roster : { ...saved.roster, shifts: hideWhy(false, usableShifts(saved.roster.shifts, timezone).shifts) }, shifts: hideWhy(may(actor, 'see_pay_rates'), out), summary: m ? summariseRoster(out, { timezone }) : summary, waiting: saved.waiting === true, ...(saved.undo_id ? { undo_id: saved.undo_id, undo_what: saved.undo_what, undo_for: 'roster' } : {}), merged: !!m, clashes: m?.clashes ?? [], kept: m?.others ?? 0, notice, ...(m?.clashes.length ? { not_saved: m.clashes.map(c => c.text) } : {}) }))
}

/** TEAM-5 — drop the changes waiting on a published week. What staff see does not change. */
async function _DELETE(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const week = qp.params.get('week_start') ?? ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return NextResponse.json({ error: 'week_start required' }, { status: 400 })
  const site = await checkSite(g.bid, qp.params.get('outlet_id'))
  if (site === undefined) return NextResponse.json({ error: 'That site is not one of yours.' }, { status: 404 })
  { const refused = await logTeamUse(g.actor, 'edit_roster', `Dropped unpublished changes for the week of ${week}`, { type: 'pos_rosters' }); if (refused) return refused }
  const now = await readWeek(g.db, g.bid, mondayOf(week), await resolveBusinessTimezone(g.bid), site)
  await savePending(g.bid, now.outletId, mondayOf(week), null)
  // The open shifts a build put up are part of what is being dropped. Any that staff can already see stay.
  if (now.published) try { await setBuildOpenings(g.bid, now.outletId, mondayOf(week), []) } catch (e) { console.error('[staff/roster] waiting open shifts were not dropped:', e instanceof Error ? e.message : String(e)); return NextResponse.json({ error: 'Your changes were dropped, but the open shifts made with them are still there. Take them off on the roster.' }, { status: 500 }) }
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/roster', _GET)
export const POST = withErrorCapture('staff/roster', _POST)
export const DELETE = withErrorCapture('staff/roster', _DELETE)
