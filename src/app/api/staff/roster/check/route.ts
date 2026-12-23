export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30
/**
 * TEAM-3 — the roster on screen, checked before it is published: each award and fatigue breach in a sentence, what could not
 * be checked, and where the week's wages sit against the owner's target. READ-ONLY (PUT saves the target). Never blocks a publish.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { addDaysYmd } from '@/lib/date-au'
import { may, routeGate, teamGate } from '@/lib/staff/team-actor'
import { loadAwardContext, loadPayPersons, shiftWallClock } from '@/lib/staff/roster'
import { readWeek } from '@/lib/staff/roster-store'
import { mondayOf, venueToday } from '@/lib/staff/schedule-week'
import { priceRoster } from '@/lib/staff/roster-price'
import { loadRosterPriceInputs, toDraftShifts } from '@/lib/staff/roster-price-load'
import { AWARD_RULES, effectiveRules, personFloor } from '@/lib/staff/award-rules'
import { checkRoster, targetLine, type CheckShift } from '@/lib/staff/roster-check'
import { checkSite, shiftsElsewhere } from '@/lib/staff/sites'
import { loadTeamRules, saveTeamRules } from '@/lib/staff/team-rules'

const Body = z.object({ week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), shifts: z.array(z.unknown()).max(500), outlet_id: z.string().nullish() }).passthrough()

async function _POST(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const { bid, actor } = g
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const week = mondayOf(parsed.data.week_start), ctx = await loadAwardContext(bid), tz = ctx.timezone as string, today = venueToday(tz)
  const draft = toDraftShifts(parsed.data.shifts)
  const told = new Map((parsed.data.shifts as Array<Record<string, unknown>>).map(s => [String(s?.id ?? ''), (s?.told as string | null | undefined) ?? null]))
  const site = await checkSite(bid, parsed.data.outlet_id)
  if (site === undefined) return NextResponse.json({ error: 'That site is not one of yours.' }, { status: 404 })
  const ids = [...new Set(draft.map(s => s.staff_member_id))]
  const [staffQ, docsQ, leaveQ, stored, before, after, rules, persons] = await Promise.all([
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,employment_type,date_of_birth').eq('business_id', bid).in('id', ids.length ? ids : ['-']),
    supabaseAdmin.from('staff_documents').select('staff_id,document_name,expiry_date').eq('business_id', bid).not('expiry_date', 'is', null).lt('expiry_date', addDaysYmd(week, 7)),
    supabaseAdmin.from('staff_leave').select('staff_id,start_date,end_date').eq('business_id', bid).eq('status', 'approved').lte('start_date', addDaysYmd(week, 6)).gte('end_date', week),
    readWeek(supabaseAdmin, bid, week, tz, site), readWeek(supabaseAdmin, bid, addDaysYmd(week, -7), tz, site), readWeek(supabaseAdmin, bid, addDaysYmd(week, 7), tz, site),
    loadTeamRules(bid), loadPayPersons(bid, ids),
  ])
  // TEAM-3 — a person is one person at every site: their hours, rest and double bookings are checked across all of them.
  const elsewhere = await shiftsElsewhere(bid, week, tz, site ?? stored.outletId)
  if (staffQ.error) return NextResponse.json({ error: staffQ.error.message }, { status: 500 })
  if (docsQ.error) return NextResponse.json({ error: docsQ.error.message }, { status: 500 })
  if (leaveQ.error) return NextResponse.json({ error: leaveQ.error.message }, { status: 500 })
  const lapsed = (docsQ.data ?? []) as Array<{ staff_id: string; document_name: string; expiry_date: string }>
  const people = ((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string; employment_type: string | null; date_of_birth: string | null }>).map(p => ({
    id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), employment_type: p.employment_type, date_of_birth: p.date_of_birth,
    lapsed: lapsed.filter(d => d.staff_id === p.id).map(d => ({ name: d.document_name, expiry: d.expiry_date })),
  }))
  const asCheck = (s: { id: string; staff_member_id: string; start_time: string; end_time: string; break_minutes: number }, t?: string | null): CheckShift => ({ id: s.id, staff_member_id: s.staff_member_id, start_time: shiftWallClock(s.start_time, ctx), end_time: shiftWallClock(s.end_time, ctx), break_minutes: Number(s.break_minutes) || 0, told: t })
  const published = !!stored.row && (stored.row.published === true || stored.row.status === 'published')
  const breaches = checkRoster({
    weekStart: week, today, awards: ctx.awards, published, people,
    shifts: draft.map(s => asCheck(s, told.get(s.id))), near: [...before.shifts, ...after.shifts].map(s => asCheck(s)), elsewhere,
    leave: (leaveQ.data ?? []) as Array<{ staff_id: string; start_date: string; end_date: string }>,
  })
  // Where the week's wages sit against forecast sales. Only for someone who may see pay.
  let target: ReturnType<typeof targetLine> | null = null, cost: { cents: number; missing: number } | null = null
  const payNotes = new Set<string>()
  if (may(actor, 'see_pay_rates')) {
    const inputs = await loadRosterPriceInputs(bid, draft, today)
    const priced = priceRoster(draft, inputs.forecast, inputs.rates, inputs.history, inputs.ctx, inputs.employment, x => {
      const pp = persons[x.staff_member_id]
      if (!pp) return undefined
      const f = personFloor(pp, ctx.awards, shiftWallClock(x.start_time, ctx).slice(0, 10))
      f.notes.forEach(n => payNotes.add(n))
      return f.floor
    })
    cost = { cents: priced.totals.cost_cents ?? priced.totals.known_cost_cents, missing: priced.totals.unknown_rate_shifts }
    target = targetLine(rules.labour_target_pct, priced.totals.cost_cents ?? (priced.totals.known_cost_cents > 0 ? priced.totals.known_cost_cents : null), priced.totals.forecast_sales, priced.totals.unknown_rate_shifts)
  }
  // This site's own weekly budget, against the wages on screen.
  const siteId = site ?? stored.outletId, budget = siteId ? rules.outlet_budget_cents[siteId] ?? null : null
  const eff = effectiveRules(ctx.awards)
  return NextResponse.json({
    week_start: week, published, breaches, budget: may(actor, 'see_pay_rates') && budget && cost !== null ? { cents: budget, cost_cents: cost.cents, missing: cost.missing } : null, target, target_pct: rules.labour_target_pct, pay_notes: [...payNotes],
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
