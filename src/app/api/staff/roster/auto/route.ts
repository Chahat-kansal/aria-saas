export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30
/**
 * TEAM-5 — the roster that builds itself. ?week= is what Aria built for that week and what it could not fill, for whoever may edit the roster.
 * Without it: the owner's switches, jobs, contracted hours and what Aria noticed. Every change is the owner's alone, and is on the record.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { may, routeGate, teamGate } from '@/lib/staff/team-actor'
import { addDaysYmd } from '@/lib/date-au'
import { dowOf, MAX_WORKS, readWork, type AutoRoster } from '@/lib/staff/auto-roster'
import { changeAuto, loadAuto, loadNoticed } from '@/lib/staff/auto-roster-store'
import { weekBuilt } from '@/lib/staff/auto-roster-run'
import { readHr } from '@/lib/staff/person-hr'
import { effectiveRules } from '@/lib/staff/award-rules'
import { loadAwardContext } from '@/lib/staff/roster'
import { venueToday } from '@/lib/staff/schedule-week'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'

const Query = z.object({ week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), outlet_id: z.string().max(60).optional() }).passthrough()
const no = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function _GET(req: Request) {
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const week = qp.params.get('week')
  if (week) {
    const g = await routeGate('edit_roster')
    if ('denied' in g) return g.denied
    const site = qp.params.get('outlet_id'), a = await loadAuto(g.bid), b = [...a.builds].reverse().find(x => x.week === week && (!site || x.outlet === site || !x.outlet))
    // A manager who may not see pay gets no line with a dollar in it.
    const pay = may(g.actor, 'see_pay_rates'), clean = (w: string) => pay || !/\$|wage/i.test(w)
    return NextResponse.json({ built: b ? { week: b.week, at: b.at, how: b.how, gaps: b.gaps.map(x => ({ ...x, why: clean(x.why) ? x.why : '' })), warnings: b.warnings.filter(clean), held: b.held ?? null, published_by_aria: b.published_by_aria === true } : null })
  }
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const bid = g.actor.businessId
  const [a, tz, ctx, staffQ] = await Promise.all([loadAuto(bid), resolveBusinessTimezone(bid), loadAwardContext(bid), supabaseAdmin.from('staff_members').select('id,first_name,last_name,employment_type,custom_fields').eq('business_id', bid).eq('status', 'active').order('first_name').limit(200)])
  if (staffQ.error) return no(staffQ.error.message, 500)
  const today = venueToday(tz), wait = (a.build_dow - dowOf(today) + 7) % 7, next = addDaysYmd(today, wait === 0 && a.last?.day === today ? 7 : wait), week_next = weekBuilt(a, next)
  const { builds: _b, ...settings } = a
  return NextResponse.json({
    settings, noticed: await loadNoticed(bid, a, tz), next: { day: next, week: week_next, notice_days: Math.round((Date.parse(week_next) - Date.parse(next)) / 86_400_000) - (a.publish ? a.publish_after : 0) },
    award_notice_days: effectiveRules(ctx.awards).roster_change_notice_days,
    people: ((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string | null; employment_type: string | null; custom_fields: unknown }>).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name ?? ''}`.trim(), type: p.employment_type, contract: a.contract[p.id] ?? null, on_file: p.employment_type === 'casual' ? null : readHr(p.custom_fields).week_hours ?? null })),
  })
}

const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('settings'), on: z.boolean().optional(), build_dow: z.number().int().min(0).max(6).optional(), ahead: z.union([z.literal(1), z.literal(2)]).optional(), publish: z.boolean().optional(), publish_after: z.number().int().min(1).max(5).optional(), same_days: z.boolean().optional(), learn: z.boolean().optional() }),
  z.object({ action: z.literal('work'), work: z.object({ name: z.string().max(60), days: z.array(z.number().int().min(0).max(6)).max(7), from: z.string().max(5), to: z.string().max(5), people: z.number().int().min(1).max(20), role: z.string().max(60).nullish() }) }),
  z.object({ action: z.literal('work_off'), id: z.string().max(80) }),
  z.object({ action: z.literal('contract'), staff_id: z.string().max(60), hours: z.number().min(0).max(38).nullable() }),
  z.object({ action: z.literal('noticed'), key: z.string().max(80), use: z.boolean() }),
])
async function _POST(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Action)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, bid = g.actor.businessId
  let change: (a: AutoRoster) => AutoRoster
  if (b.action === 'settings') { const { action: _a, ...patch } = b, given = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)); change = a => ({ ...a, ...given }) }
  else if (b.action === 'work') {
    const w = readWork({ ...b.work, id: crypto.randomUUID() })
    if (!w) return no('Give the job a name, at least one day, and an end time after the start.')
    if ((await loadAuto(bid)).works.length >= MAX_WORKS) return no(`You can have up to ${MAX_WORKS} jobs. Take one off first.`)
    change = a => ({ ...a, works: [...a.works, w] })
  } else if (b.action === 'work_off') change = a => ({ ...a, works: a.works.filter(w => w.id !== b.id) })
  else if (b.action === 'contract') {
    const { data, error } = await supabaseAdmin.from('staff_members').select('id').eq('id', b.staff_id).eq('business_id', bid).limit(1).maybeSingle()
    if (error) return no(error.message, 500)
    if (!data) return no('That person is not on your team.', 404)
    change = a => { const { [b.staff_id]: _old, ...rest } = a.contract; return { ...a, contract: b.hours ? { ...rest, [b.staff_id]: b.hours } : rest } }
  } else change = a => ({ ...a, learn_off: b.use ? a.learn_off.filter(k => k !== b.key) : [...a.learn_off, b.key] })
  // It decides who works without the owner looking, so the change is on the record first.
  const logged = await logAuditEvent(supabaseAdmin, { businessId: bid, userId: g.actor.userId, action: 'team.auto_roster_changed', resourceType: 'auto_roster', request: req, metadata: b })
  if (logged.error) return no('This could not be recorded, so it was not done. Try again.', 500)
  await changeAuto(bid, change)
  return NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/roster/auto', _GET)
export const POST = withErrorCapture('staff/roster/auto', _POST)
