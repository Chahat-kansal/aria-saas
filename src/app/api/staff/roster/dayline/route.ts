export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30
/**
 * TEAM-2 — Day line. The owner, or a manager the owner lets edit the roster. READS ONLY, apart from the hours the owner says someone wants: a moved
 * shift is an edit on the page, saved by the roster's own Save draft and Publish.
 * GET  ?week_start&outlet_id   the week. &part=grid  all of it but what each hour needs. &part=needs  only that. &to=<date>  several weeks. ?phones=1  every number, for the owner. ?call=<staff id>  one person's number, for the owner's call button only.
 * POST who | cost | wants
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { costChange, loadDayLine, loadLineNeeds, loadSpan, phoneOf, phonesOf, whoFor } from '@/lib/staff/dayline-load'
import { saveWants } from '@/lib/staff/hours-wanted-store'
import { checkSite } from '@/lib/staff/sites'
import { deny, may, OWNER_ONLY, routeGate } from '@/lib/staff/team-actor'

const YMD = z.string().regex(/^\d{4}-\d{2}-\d{2}$/), no = (error: string, status = 400) => NextResponse.json({ error }, { status })
const Query = z.object({ week_start: YMD.optional(), outlet_id: z.string().optional(), call: z.string().max(40).optional(), phones: z.string().max(3).optional(), to: YMD.optional(), part: z.enum(['grid', 'needs']).optional() }).passthrough()
const NOT_YOURS = 'That site is not one of yours.'

async function _GET(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const owner = g.actor.kind === 'owner', call = qp.params.get('call')
  if (call) return owner ? NextResponse.json({ phone: await phoneOf(g.bid, call) }) : deny(OWNER_ONLY)
  // The owner's phone column and call list. Asked for only when one of them is on screen.
  if (qp.params.get('phones')) return owner ? NextResponse.json({ phones: await phonesOf(g.bid) }) : deny(OWNER_ONLY)
  const week = qp.params.get('week_start')
  if (!week) return no('week_start required')
  const site = await checkSite(g.bid, qp.params.get('outlet_id'))
  if (site === undefined) return no(NOT_YOURS, 404)
  // TEAM-5 — several weeks, read only: ?week_start is the first day and ?to the last.
  const to = qp.params.get('to')
  if (to) return to < week || Date.parse(to) - Date.parse(week) > 41 * 86_400_000 ? no('Pick up to 6 weeks.') : NextResponse.json(await loadSpan(g.bid, week, to, site, owner))
  const part = qp.params.get('part')
  if (part === 'needs') return NextResponse.json(await loadLineNeeds(g.bid, week, site))
  return NextResponse.json(await loadDayLine(g.bid, week, site, { owner, pay: may(g.actor, 'see_pay_rates') }, new Date(), { needs: part !== 'grid' }))
}

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('who'), date: YMD, from: z.number().int().min(0).max(1440), to: z.number().int().min(15).max(2880), role: z.string().max(80).nullable(), outlet_id: z.string().nullish(), shifts: z.array(z.unknown()).max(500), exact: z.boolean().default(false) }),
  z.object({ action: z.literal('cost'), was: z.unknown(), now: z.unknown() }),
  z.object({ action: z.literal('wants'), staff_id: z.string().max(40), min: z.union([z.number(), z.string(), z.null()]), max: z.union([z.number(), z.string(), z.null()]), shifts: z.union([z.number(), z.string(), z.null()]) }),
])
async function _POST(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, pay = may(g.actor, 'see_pay_rates')
  if (b.action === 'wants') {
    if (g.actor.kind !== 'owner') return deny(OWNER_ONLY)
    const err = await saveWants(g.bid, b.staff_id, 'owner', b)
    return err ? no(err) : NextResponse.json({ ok: true })
  }
  if (b.action === 'cost') return NextResponse.json(pay ? await costChange(g.bid, b.was, b.now) : { was: null, now: null, hidden: true })
  if (b.to <= b.from) return no('The finish has to be after the start.')
  const site = await checkSite(g.bid, b.outlet_id)
  if (site === undefined) return no(NOT_YOURS, 404)
  return NextResponse.json(await whoFor(g.bid, { date: b.date, from: b.from, to: b.to, role: b.role, site, shifts: b.shifts, exact: b.exact }, pay))
}
export const GET = withErrorCapture('staff/roster/dayline', _GET)
export const POST = withErrorCapture('staff/roster/dayline', _POST)
