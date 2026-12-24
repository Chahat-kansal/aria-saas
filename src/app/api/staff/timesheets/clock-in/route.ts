export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { clockIn } from '@/lib/staff/timesheets'
import { getBid } from '@/lib/auth/get-bid'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueHm } from '@/lib/ui/venue-time'
import { pinLookup, verifyStaffPin, upgradeStaffPin } from '@/lib/pos/staff-pin'
import { z } from 'zod'
import { validateOptionalBody, zId, zNumeric } from '@/lib/api/validate'

// M21 — a walk-up clock-in: the PIN, optional outlet and optional GPS fix. The handler keeps its own messages.
const ClockInBody = z.object({
  pin: zNumeric.nullish(),
  outlet_id: zId.nullish(),
  latitude: z.number().nullish(),
  longitude: z.number().nullish(),
  accuracy: z.number().nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const parsed = await validateOptionalBody(req, ClockInBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  const pin = String(body.pin ?? '').trim()
  if (!pin) return NextResponse.json({ error: 'PIN required' }, { status: 400 })

  // SEC-PIN-1 — SHAPE B, same two-step as verify-override: pin_lookup narrows, pin_hash
  // authenticates. This is the walk-up-and-type-four-digits flow, so there is no staff_id to key on.
  const lookup = pinLookup(bid, pin)
  const baseSelect = () => supabase.from('pos_staff')
    .select('id,name,is_active,pin,pin_hash').eq('business_id', bid)

  let staff: Record<string, unknown> | null = null
  if (lookup) {
    const { data } = await baseSelect().eq('pin_lookup', lookup).maybeSingle()
    if (data && await verifyStaffPin(pin, (data as Record<string, unknown>).pin_hash as string)) {
      staff = data as Record<string, unknown>
    }
  }
  // LEGACY FALLBACK — see verify-override. Remove in SEC-PIN-2.
  if (!staff) {
    const { data } = await baseSelect().eq('pin', pin).maybeSingle()
    if (data) {
      staff = data as Record<string, unknown>
      await upgradeStaffPin(supabase, 'pos_staff', String(staff.id), bid, pin)
    }
  }

  if (!staff) return NextResponse.json({ error: 'Invalid PIN' }, { status: 401 })
  if (!staff.is_active) return NextResponse.json({ error: 'Staff account inactive' }, { status: 403 })

  const result = await clockIn(bid, String(staff.id), body.outlet_id ? String(body.outlet_id) : null)
  if (!result) return NextResponse.json({ error: 'Already clocked in' }, { status: 409 })

  // Store GPS if provided
  if (body.latitude != null && body.longitude != null) {
    must(await supabase.from('pos_timesheets')
      .update({ notes: 'GPS: ' + body.latitude.toFixed(6) + ',' + body.longitude.toFixed(6) + ' (±' + Math.round(body.accuracy ?? 0) + 'm)' })
      .eq('id', result.timesheet_id), 'pos_timesheets update')
  }

  return NextResponse.json({
    ok: true,
    staff_name: result.staff_name,
    clock_in: result.clock_in,
    timesheet_id: result.timesheet_id,
    gps_recorded: body.latitude != null,
    message: 'Welcome ' + result.staff_name + '! Clocked in at ' + venueHm(result.clock_in, await resolveBusinessTimezone(bid)) + '.',
  })
}

export const POST = withErrorCapture('staff/timesheets/clock-in', _POST)
