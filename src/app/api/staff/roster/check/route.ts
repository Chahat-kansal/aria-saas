export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30
/**
 * TEAM-3 — the roster on screen, checked before it is published: each award and fatigue breach in a sentence, what could not
 * be checked, and where the week's wages sit against the owner's target. READ-ONLY (PUT saves the target). Never blocks a publish.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { may, routeGate, teamGate } from '@/lib/staff/team-actor'
import { loadPayPersons, shiftWallClock } from '@/lib/staff/roster'
import { priceRoster } from '@/lib/staff/roster-price'
import { loadRosterPriceInputs } from '@/lib/staff/roster-price-load'
import { AWARD_RULES, effectiveRules, personFloor } from '@/lib/staff/award-rules'
import { targetLine } from '@/lib/staff/roster-check'
import { checkWeek, stopped } from '@/lib/staff/roster-check-load'
import { checkSite } from '@/lib/staff/sites'
import { loadTeamRules, saveTeamRules } from '@/lib/staff/team-rules'

const Body = z.object({ week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), shifts: z.array(z.unknown()).max(500), outlet_id: z.string().nullish() }).passthrough()

async function _POST(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const { bid, actor } = g
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const site = await checkSite(bid, parsed.data.outlet_id)
  if (site === undefined) return NextResponse.json({ error: 'That site is not one of yours.' }, { status: 404 })
  const { week, ctx, today, draft, published, siteId, breaches } = await checkWeek(bid, parsed.data.week_start, parsed.data.shifts, site)
  const [rules, persons] = await Promise.all([loadTeamRules(bid), loadPayPersons(bid, [...new Set(draft.map(s => s.staff_member_id))])])
  // Where the week's wages sit against forecast sales. Only for someone who may see pay.
  let target: ReturnType<typeof targetLine> | null = null, cost: { cents: number; missing: number } | null = null
  const payNotes = new Set<string>()
  if (may(actor, 'see_pay_rates')) {
    const inputs = await loadRosterPriceInputs(bid, draft, today, siteId)
    const priced = priceRoster(draft, inputs.forecast, inputs.rates, inputs.history, inputs.ctx, inputs.employment, x => {
      const pp = persons[x.staff_member_id]
      if (!pp) return undefined
      const f = personFloor(pp, ctx.awards, shiftWallClock(x.start_time, ctx).slice(0, 10))
      f.notes.forEach(n => payNotes.add(n))
      return f.floor
    }, inputs.week)
    cost = { cents: priced.totals.cost_cents ?? priced.totals.known_cost_cents, missing: priced.totals.unknown_rate_shifts }
    target = targetLine(rules.labour_target_pct, priced.totals.cost_cents ?? (priced.totals.known_cost_cents > 0 ? priced.totals.known_cost_cents : null), priced.totals.forecast_sales, priced.totals.unknown_rate_shifts)
  }
  // This site's own weekly budget, against the wages on screen.
  const budget = siteId ? rules.outlet_budget_cents[siteId] ?? null : null
  const eff = effectiveRules(ctx.awards)
  return NextResponse.json({
    week_start: week, published, breaches, stops: stopped(breaches, rules).map(b => b.text), budget: may(actor, 'see_pay_rates') && budget && cost !== null ? { cents: budget, cost_cents: cost.cents, missing: cost.missing } : null, target, cost, target_pct: rules.labour_target_pct, pay_notes: [...payNotes],
    rules: { confirmed: eff.confirmed, names: eff.names, read_on: AWARD_RULES[eff.awards[0]].read_on, sources: eff.awards.map(k => ({ name: AWARD_RULES[k].name, url: AWARD_RULES[k].source_url, current_to: AWARD_RULES[k].current_to })) },
  })
}

const TargetBody = z.object({ labour_target_pct: z.union([z.number(), z.string(), z.null()]) })
async function _PUT(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, TargetBody)
  if ('error' in parsed) return parsed.error
  const raw = parsed.data.labour_target_pct, n = Number(raw)
  if (raw !== null && raw !== '' && !(n >= 1 && n <= 100)) return NextResponse.json({ error: 'A wage target is a percentage of sales between 1 and 100.' }, { status: 400 })
  const rules = await saveTeamRules(g.actor.businessId, { labour_target_pct: raw === null || raw === '' ? null : n })
  return NextResponse.json({ ok: true, labour_target_pct: rules.labour_target_pct })
}

export const POST = withErrorCapture('staff/roster/check', _POST)
export const PUT = withErrorCapture('staff/roster/check', _PUT)
