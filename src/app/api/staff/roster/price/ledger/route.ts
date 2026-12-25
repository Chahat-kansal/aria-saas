export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { getBid } from '@/lib/auth/get-bid'
import { resolveMembership, requireOwner } from '@/lib/access/membership'
import { todayAEST } from '@/lib/date-au'
import { priceRoster } from '@/lib/staff/roster-price'
import { loadRosterPriceInputs, toDraftShifts } from '@/lib/staff/roster-price-load'
import { buildRosterEditLedgerRow, snapshotOf } from '@/lib/staff/roster-price-ledger'

// MB1 P5 — records the before/after cost of a draft the owner changed after seeing the cost card.
// Both sides are re-priced HERE from the shifts sent (the client's numbers are not trusted). Audit
// row only (status 'executed'): no push, no 'proposed' event, no savings figure (MB18).
const LedgerBody = z.object({
  week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shown_at: z.string().min(10).max(40),
  trigger: z.enum(['save', 'publish']),
  before_shifts: z.array(z.unknown()).max(500),
  after_shifts: z.array(z.unknown()).max(500),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const denied = requireOwner(await resolveMembership(user.id, bid))
  if (denied) return denied

  const parsed = await validateBody(req, LedgerBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const before = toDraftShifts(body.before_shifts)
  const after = toDraftShifts(body.after_shifts)

  const today = todayAEST()
  const [bIn, aIn] = await Promise.all([loadRosterPriceInputs(bid, before, today), loadRosterPriceInputs(bid, after, today)])
  const row = buildRosterEditLedgerRow({
    business_id: bid,
    week_start: body.week_start,
    shown_at: body.shown_at,
    trigger: body.trigger,
    before: snapshotOf(before, priceRoster(before, bIn.forecast, bIn.rates, bIn.history, bIn.ctx, bIn.employment, undefined, bIn.week)),
    after: snapshotOf(after, priceRoster(after, aIn.forecast, aIn.rates, aIn.history, aIn.ctx, aIn.employment, undefined, aIn.week)),
    now: new Date().toISOString(),
  })
  if (!row) return NextResponse.json({ recorded: false, reason: 'unchanged' })

  const { data, error } = await supabaseAdmin.from('aria_autopilot_actions').insert(row).select('id').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ recorded: true, id: data.id })
}

export const POST = withErrorCapture('staff/roster/price/ledger', _POST)
