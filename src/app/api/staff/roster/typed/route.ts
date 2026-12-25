export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60
/** TEAM-3 — a roster change typed in words, handed back as a proposal with its cost and what it would break. Saves nothing: putting it on screen and saving are two more taps by a person. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { callModel } from '@/lib/ai/gateway'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { localWallClock } from '@/lib/staff/award-pay'
import { hydrateShiftCosts, loadAwardContext, type ShiftEntry } from '@/lib/staff/roster'
import { checkWeek } from '@/lib/staff/roster-check-load'
import { usableShifts } from '@/lib/staff/roster-shape'
import { applyTyped, changeWords, typedPrompt, TYPED_SYSTEM } from '@/lib/staff/roster-typed'
import { mondayOf, weekDatesFrom } from '@/lib/staff/schedule-week'
import { checkSite } from '@/lib/staff/sites'
import { hidePay, may, routeGate } from '@/lib/staff/team-actor'

const Body = z.object({ week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), outlet_id: z.string().nullish(), shifts: z.array(z.unknown()).max(200), ask: z.string().trim().min(3).max(400) })
const no = (error: string, status = 400) => NextResponse.json({ error }, { status })
async function _POST(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const { bid, actor } = g, b = parsed.data, site = await checkSite(bid, b.outlet_id)
  if (site === undefined) return no('That site is not one of yours.', 404)
  const ctx = await loadAwardContext(bid), tz = ctx.timezone as string, week = weekDatesFrom(mondayOf(b.week_start)), { shifts, skipped } = usableShifts(b.shifts, tz)
  if (skipped) return no(`${skipped} of these shifts have no person or no valid time. Fix them first.`)
  const staffQ = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,position,color').eq('business_id', bid).eq('status', 'active').order('first_name').limit(100)
  if (staffQ.error) return no(staffQ.error.message, 500)
  const people = ((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string | null; position: string | null; color: string | null }>).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name ?? ''}`.trim(), position: p.position, color: p.color }))
  const r = await callModel<Record<string, unknown>>({ businessId: bid, agentKey: 'roster_edit', role: 'chat', model: 'haiku', systemPrompt: TYPED_SYSTEM, userPrompt: typedPrompt(b.ask, week, shifts, people), maxTokens: 1500, temperature: 0, requestSummary: 'roster_edit' }, {})
  if (!r.ok) return no('Aria could not read that just now. Nothing was changed. Try again, or change the shift by hand.', 503)
  const done = applyTyped(r.data, shifts, people, week, localWallClock(new Date().toISOString(), tz), site ?? shifts[0]?.outlet_id ?? null), lines = changeWords(shifts, done.shifts)
  if (!lines.length) return NextResponse.json({ lines: [], question: done.question ?? 'Which shift do you mean? Say the person and the day.', dropped: done.dropped })
  // The cost of what changed, both sides priced the same way. One unknown wage makes the difference unknown.
  const changed = (list: ShiftEntry[]) => list.filter(s => done.touched.includes(s.id)), price = (list: ShiftEntry[], week: ShiftEntry[]) => (list.length ? hydrateShiftCosts(list, bid, supabaseAdmin, week) : Promise.resolve([] as ShiftEntry[]))
  const [was, is, before, after] = await Promise.all([price(changed(shifts), shifts), price(changed(done.shifts), done.shifts), checkWeek(bid, week[0], shifts, site), checkWeek(bid, week[0], done.shifts, site)])
  const priced = new Map(is.map(s => [s.id, s])), next = done.shifts.map(s => priced.get(s.id) ?? s), known = [...was, ...is].every(s => s.cost_cents > 0 && !s.pay_flags?.includes('rate_unknown')), total = (l: ShiftEntry[]) => l.reduce((t, s) => t + s.cost_cents, 0)
  const old = new Set(before.breaches.map(x => x.text))
  return NextResponse.json(hidePay(actor, {
    lines, question: null, dropped: done.dropped, shifts: next, warns: after.breaches.filter(x => x.kind !== 'not_checked' && !old.has(x.text)).map(x => x.text),
    cost: may(actor, 'see_pay_rates') ? { known, change_cents: known ? total(is) - total(was) : null } : null,
  }))
}
export const POST = withErrorCapture('staff/roster/typed', _POST)
