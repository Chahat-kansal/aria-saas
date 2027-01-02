export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolveOwnerBusinessId } from '@/lib/community/resolveOwnerBusinessId'
import { validateHoursPayload, isAllowedTimezone, type HoursRow } from '@/lib/trading-hours'
import { z } from 'zod'
import { beforeChange, keepUndo } from '@/lib/undo/store'
import { validateBody } from '@/lib/api/validate'

// The shape is checked here; the day-by-day rules (seven days, close after open) are
// validateHoursPayload's, so the owner gets a message that names the day.
const TradingHoursBody = z.object({
  days: z.array(z.object({
    day_of_week: z.number(),
    is_closed: z.boolean().optional(),
    open: z.string().nullish(),
    close: z.string().nullish(),
  }).passthrough()).max(14),
  timezone: z.string().nullish(),
})

// FIX-ROUND-5 P1 — the owner's trading-hours editor (Settings → Business Profile).
// Reads/writes the SAME business_hours rows onboarding provision seeds (see src/lib/trading-hours.ts
// for the live shape). Owner-only: the business is resolved by resolveOwnerBusinessId, which only
// returns a business whose businesses.user_id is this user — a business id is never taken from the
// client. Every Supabase error is returned to the caller (RULE 7), never swallowed into a 200.

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await resolveOwnerBusinessId(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'Only the business owner can view trading hours here.' }, { status: 403 })

  const [hoursRes, bizRes] = await Promise.all([
    supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', bid).order('day_of_week'),
    supabaseAdmin.from('businesses').select('timezone').eq('id', bid).maybeSingle(),
  ])
  if (hoursRes.error) return NextResponse.json({ error: 'Could not load trading hours: ' + hoursRes.error.message }, { status: 500 })
  if (bizRes.error) return NextResponse.json({ error: 'Could not load the venue time zone: ' + bizRes.error.message }, { status: 500 })

  return NextResponse.json({
    hours: (hoursRes.data ?? []) as HoursRow[],
    timezone: (bizRes.data as { timezone?: string | null } | null)?.timezone ?? null,
  })
}

async function _PUT(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await resolveOwnerBusinessId(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'Only the business owner can change trading hours.' }, { status: 403 })

  const parsed = await validateBody(req, TradingHoursBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  const v = validateHoursPayload(body.days)
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 })

  let tzToWrite: string | null = null
  if (body.timezone !== undefined && body.timezone !== null) {
    const { data: cur, error: curErr } = await supabaseAdmin.from('businesses').select('timezone').eq('id', bid).maybeSingle()
    if (curErr) return NextResponse.json({ error: 'Could not read the venue time zone: ' + curErr.message }, { status: 500 })
    const current = (cur as { timezone?: string | null } | null)?.timezone ?? null
    if (!isAllowedTimezone(body.timezone, current)) return NextResponse.json({ error: 'Pick an Australian time zone from the list.' }, { status: 400 })
    if (body.timezone !== current) tzToWrite = body.timezone
  }

  const before = await Promise.all([beforeChange('business_hours', bid), ...(tzToWrite ? [beforeChange('businesses', bid, [bid])] : [])])
  const { error: upErr } = await supabaseAdmin
    .from('business_hours')
    .upsert(v.rows.map(r => ({ ...r, business_id: bid })), { onConflict: 'business_id,day_of_week' })
  if (upErr) return NextResponse.json({ error: 'Could not save trading hours: ' + upErr.message }, { status: 500 })

  if (tzToWrite) {
    const { error: tzErr } = await supabaseAdmin.from('businesses').update({ timezone: tzToWrite }).eq('id', bid)
    if (tzErr) return NextResponse.json({ error: 'Hours saved, but the time zone did not: ' + tzErr.message }, { status: 500 })
  }

  const { data: saved, error: readErr } = await supabaseAdmin
    .from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', bid).order('day_of_week')
  if (readErr) return NextResponse.json({ error: 'Saved, but could not read the hours back: ' + readErr.message }, { status: 500 })

  return NextResponse.json({ ok: true, hours: saved ?? [], timezone_changed: !!tzToWrite, ...(await keepUndo({ businessId: bid, userId: user.id, what: 'opening_hours', before })) })
}

export const GET = withErrorCapture('settings/trading-hours', _GET)
export const PUT = withErrorCapture('settings/trading-hours', _PUT)
