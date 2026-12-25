export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60
/**
 * TEAM-7 (bars 1 and 2) — the week's sales plan. GET reads and writes nothing. POST keeps the manager's own forecast for a day.
 * The owner, or a manager the owner let edit the roster. Dollars go only to someone who may see pay, and only they may type one.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readWeek } from '@/lib/staff/roster-store'
import { withoutMoney, type SalesPlan } from '@/lib/staff/sales-plan'
import { loadSalesPlan, saveTyped } from '@/lib/staff/sales-plan-load'
import { saveSalesPerHour } from '@/lib/staff/sales-plan-store'
import { mondayOf } from '@/lib/staff/schedule-week'
import { checkSite } from '@/lib/staff/sites'
import { deny, logTeamUse, may, teamGate } from '@/lib/staff/team-actor'

const YMD = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const real = (d: string) => { const t = new Date(d + 'T12:00:00Z'); return !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d }
const NOT_YOURS = 'That site is not one of yours.'

async function _GET(req: Request) {
  const g = await teamGate('edit_roster')
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, z.object({ week: YMD, outlet_id: z.string().optional() }).passthrough())
  if ('error' in qp) return qp.error
  const day = String(qp.params.get('week'))
  if (!real(day)) return deny('Pick a real date.', 400)
  const bid = g.actor.businessId, site = await checkSite(bid, qp.params.get('outlet_id'))
  if (site === undefined) return deny(NOT_YOURS, 404)
  const p = await loadSalesPlan(bid, mondayOf(day), site), money = may(g.actor, 'see_pay_rates')
  const out: SalesPlan = { ...p, days: money ? p.days : p.days.map(withoutMoney), avg_hour_cents: money ? p.avg_hour_cents : null, per_hour: money ? p.per_hour : null, money, may_change: money, owner: g.actor.kind === 'owner' }
  return NextResponse.json(out)
}

const Body = z.object({ week: YMD, outlet_id: z.string().nullish(), days: z.array(z.object({ date: YMD, amount: z.number().finite().min(0).max(9_999_999).nullable() })).min(1).max(7) })
async function _POST(req: Request) {
  const g = await teamGate('edit_roster')
  if ('denied' in g) return g.denied
  if (!may(g.actor, 'see_pay_rates')) return deny('The owner has not let you see dollar figures, so you cannot change the sales plan.')
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, week = mondayOf(b.week), bid = g.actor.businessId
  if (!real(b.week) || b.days.some(d => !real(d.date) || d.date < week || d.date > addDaysYmd(week, 6))) return deny('One of those days is not in this week.', 400)
  const site = await checkSite(bid, b.outlet_id)
  if (site === undefined) return deny(NOT_YOURS, 404)
  const refused = await logTeamUse(g.actor, 'edit_roster', `Changed the sales plan for the week of ${week}`, { type: 'sales_plans' }, { days: b.days })
  if (refused) return refused
  // Always the same site the plan is read for, so a figure typed with no site picked is found again.
  const outlet = site ?? (await readWeek(supabaseAdmin, bid, week, await resolveBusinessTimezone(bid), null)).outletId
  const failed = await saveTyped(bid, week, outlet, b.days.map(d => ({ date: d.date, amount: d.amount === null ? null : Math.round(d.amount * 100) / 100 })), g.actor.userId)
  if (failed.length === b.days.length) return deny('The plan could not be saved. Please try again.', 500)
  return NextResponse.json({ ok: true, ...(failed.length ? { not_saved: failed.map(d => d.split('-').reverse().join('/')) } : {}) })
}
/** The owner's own "sales per hour of work". Owner only: the auto-built week and the labour agent go by it too. */
async function _PUT(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, z.object({ sales_per_hour: z.number().finite().min(1).max(10_000).nullable() }))
  if ('error' in parsed) return parsed.error
  const n = parsed.data.sales_per_hour, err = await saveSalesPerHour(g.actor.businessId, n === null ? null : Math.round(n * 100) / 100)
  if (err) { console.error('[sales-plan] sales per hour not saved:', err); return deny('That could not be saved. Please try again.', 500) }
  return NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/sales-plan', _GET)
export const POST = withErrorCapture('staff/sales-plan', _POST)
export const PUT = withErrorCapture('staff/sales-plan', _PUT)
