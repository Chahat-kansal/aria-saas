export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60
/** TEAM-3 — sites: each one's week against its budget, and who works where. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { mutateDoc } from '@/lib/inbox/store'
import { teamGate } from '@/lib/staff/team-actor'
import { patchHr } from '@/lib/staff/person-hr'
import { venueMonday } from '@/lib/staff/schedule-week'
import { loadSitePeople, loadSites, siteWeek } from '@/lib/staff/sites'
import { normaliseTeamRules, type TeamRules } from '@/lib/staff/team-rules'

const Query = z.object({ week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).passthrough(), no = (error: string, status = 400) => NextResponse.json({ error }, { status })
async function _GET(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const bid = g.actor.businessId, sites = await loadSites(bid)
  const [people, w] = await Promise.all([loadSitePeople(bid), siteWeek(bid, qp.params.get('week') ?? venueMonday(await resolveBusinessTimezone(bid)))])
  return NextResponse.json({ sites, people, week: w.week, lines: w.sites })
}
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('budget'), outlet_id: z.string(), cents: z.number().int().positive().max(100_000_000).nullable() }),
  z.object({ action: z.literal('person'), staff_member_id: z.string(), home: z.string().nullable(), also: z.array(z.string()).max(20) }),
])
async function _POST(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Action)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, bid = g.actor.businessId, mine = new Set((await loadSites(bid)).map(s => s.id))
  if (b.action === 'budget') {
    if (!mine.has(b.outlet_id)) return no('That site is not one of yours.', 404)
    // One site's figure is changed inside the shared document, so two tabs setting two sites keep both.
    await mutateDoc<TeamRules>(bid, 'team_rules', normaliseTeamRules, d => { const o = { ...d.outlet_budget_cents }; if (b.cents === null) delete o[b.outlet_id]; else o[b.outlet_id] = b.cents; return { doc: { ...d, outlet_budget_cents: o } } })
    return NextResponse.json({ ok: true })
  }
  if ([b.home, ...b.also].some(x => x && !mine.has(x))) return no('That site is not one of yours.', 404)
  const r = await patchHr(bid, b.staff_member_id, { home_outlet: b.home, outlets: [...new Set(b.also)].filter(x => x !== b.home) })
  return 'error' in r ? no(r.error, r.status) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/sites', _GET)
export const POST = withErrorCapture('staff/sites', _POST)
