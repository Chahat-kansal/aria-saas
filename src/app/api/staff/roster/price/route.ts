export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { getBid } from '@/lib/auth/get-bid'
import { resolveMembership, requireOwner } from '@/lib/access/membership'
import { todayAEST } from '@/lib/date-au'
import { priceRoster } from '@/lib/staff/roster-price'
import { loadEmploymentTypes, loadPayPersons, shiftWallClock } from '@/lib/staff/roster'
import { personFloor } from '@/lib/staff/award-rules'
import { buildPayChecks, buildPriceCard } from '@/lib/staff/roster-price-card'
import { checkUnderpays } from '@/lib/staff/roster-underpay'
import { loadCoverInputs, loadRosterPriceInputs, toDraftShifts } from '@/lib/staff/roster-price-load'
import { rankCover } from '@/lib/staff/roster-cover'

// MB1 PRICED-ROSTER — prices the draft the owner is looking at, before Publish. READ-ONLY: writes
// nothing, never blocks publishing (D2 parked), sends nothing (D3 parked). Owner-only: the card
// shows wage cost, which is the owner's number, not a manager's.
const PriceBody = z.object({
  week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shifts: z.array(z.unknown()).max(500),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const denied = requireOwner(await resolveMembership(user.id, bid))
  if (denied) return denied

  const parsed = await validateBody(req, PriceBody)
  if ('error' in parsed) return parsed.error
  const shifts = toDraftShifts(parsed.data.shifts)

  const inputs = await loadRosterPriceInputs(bid, shifts, todayAEST(), (parsed.data.shifts as Array<{ outlet_id?: unknown } | null>).map(x => x?.outlet_id).find((x): x is string => typeof x === 'string' && !!x) ?? null)
  // TEAM-3 — priced against each person's own award minimum (classification level; a junior rate only when it can be proved).
  const persons = await loadPayPersons(bid, shifts.map(x => x.staff_member_id))
  const priced = priceRoster(shifts, inputs.forecast, inputs.rates, inputs.history, inputs.ctx, inputs.employment,
    x => (persons[x.staff_member_id] ? personFloor(persons[x.staff_member_id], inputs.ctx.awards, shiftWallClock(x.start_time, inputs.ctx).slice(0, 10)).floor : undefined), inputs.week)
  const card = buildPriceCard(priced, parsed.data.week_start, new Date().toISOString())
  // MB1 P3 — advisory "check" flags only; never blocks publishing (D2), never an award-compliance claim (M165).
  card.pay_checks = buildPayChecks(checkUnderpays(shifts, priced, inputs.ratesOnFile, inputs.award), inputs.award)
  // MB1 P4 — sick cover, ranked for the OWNER. Draft only: no message, offer or roster change (D3 parked).
  const cov = await loadCoverInputs(bid, shifts)
  const salesByDate = Object.fromEntries(priced.days.map(d => [d.date, d.forecast_sales]))
  card.cover = rankCover(shifts, cov.leave, cov.staff, cov.unavailable, cov.candidateRates, salesByDate, inputs.ctx,
    await loadEmploymentTypes(bid, cov.staff.map(c => c.id)))
  return NextResponse.json({ card, priced })
}

export const POST = withErrorCapture('staff/roster/price', _POST)
