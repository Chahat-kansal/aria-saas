export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { summariseRoster, hydrateShiftCosts } from '@/lib/staff/roster'
import type { ShiftEntry } from '@/lib/staff/roster'
import { getBid } from '@/lib/auth/get-bid'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ week_start: z.string().optional() }).passthrough()

// M21 — one week's roster (its shifts and status). The handler keeps its own 'week_start required' and defaults.
const RosterBody = z.object({
  week_start: z.string().nullish(),
  outlet_id: zId.nullish(),
  shifts: z.array(z.unknown()).nullish(),
  status: z.string().nullish(),
}).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ roster: null, shifts: [], summary: { total_hours: 0, total_cost_cents: 0, by_day: {}, by_staff: {}, conflicts: [] } })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const weekStart = searchParams.get('week_start')
  if (!weekStart) return NextResponse.json({ error: 'week_start required' }, { status: 400 })

  const { data: roster } = await supabase.from('pos_rosters')
    .select('*').eq('business_id', bid).eq('week_start', weekStart).maybeSingle()

  if (!roster) {
    return NextResponse.json({ roster: null, shifts: [], summary: { total_hours: 0, total_cost_cents: 0, by_day: {}, by_staff: {}, conflicts: [] } })
  }

  const shifts = Array.isArray(roster.shifts) ? roster.shifts as ShiftEntry[] : []
  return NextResponse.json({ roster, shifts, summary: summariseRoster(shifts, { timezone: await resolveBusinessTimezone(bid) }) })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const parsed = await validateBody(req, RosterBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const weekStart = String(body.week_start ?? '')
  if (!weekStart) return NextResponse.json({ error: 'week_start required' }, { status: 400 })

  const rawShifts = Array.isArray(body.shifts) ? body.shifts as Omit<ShiftEntry, 'cost_cents'>[] : []
  const status = String(body.status ?? 'draft')
  const shifts = await hydrateShiftCosts(rawShifts, bid)
  const summary = summariseRoster(shifts, { timezone: await resolveBusinessTimezone(bid) })

  const upsertData = {
    business_id: bid,
    outlet_id: body.outlet_id ? String(body.outlet_id) : null,
    week_start: weekStart,
    shifts,
    total_hours: summary.total_hours,
    total_cost_cents: summary.total_cost_cents,
    published: status === 'published',
    published_at: status === 'published' ? new Date().toISOString() : null,
    status,
    updated_at: new Date().toISOString(),
  }

  // LIVE-REPAIR-4 C3 — a failed read must not fall through to a duplicate insert, and a failed write
  // answers 500 instead of { roster: null } with a 200.
  const { data: existing, error: existingErr } = await supabase.from('pos_rosters').select('id').eq('business_id', bid).eq('week_start', weekStart).maybeSingle()
  if (existingErr) return NextResponse.json({ error: existingErr.message }, { status: 500 })
  let roster
  if (existing) {
    const { data, error } = await supabase.from('pos_rosters').update(upsertData).eq('id', String(existing.id)).select('*').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    roster = data
  } else {
    const { data, error } = await supabase.from('pos_rosters').insert(upsertData).select('*').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    roster = data
  }
  return NextResponse.json({ roster, shifts, summary })
}

export const GET = withErrorCapture('staff/roster', _GET)
export const POST = withErrorCapture('staff/roster', _POST)
