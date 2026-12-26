export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { z } from 'zod'
import { validateBody, validateOptionalBody, zFlag, zId } from '@/lib/api/validate'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from '@/lib/staff/award-pay'
import { checkOneOff, checkRecurring, mayReplaceWeek, sameWeek, shiftsHit } from '@/lib/staff/availability-rules'
import { getOwnShifts } from '@/lib/staff/portal'
import { availabilityIsAsked, type StoredAvailability } from '@/lib/staff/availability-requests'
import { availabilityCounts, type AvailabilityRow } from '@/lib/staff/roster-shape'
import { venueToday } from '@/lib/staff/schedule-week'

/**
 * TEAM-2 — which of this person's published shifts a new "can't work" lands on. Saying you can't work does not take you
 * off a shift you already have, so the app says so and points at "I can't" on that shift. A failed look-up is no warning,
 * never a failed save.
 */
async function landsOn(staffId: string, businessId: string, rows: AvailabilityRow[], timezone: string): Promise<string[]> {
  try { return shiftsHit(rows, await getOwnShifts(staffId, businessId, 5), localWallClock(new Date().toISOString(), timezone)) } catch (e) { console.error('[staff/portal/availability] shift look-up failed:', (e as Error).message); return [] }
}
const RemoveBody = z.object({ id: zId }).passthrough()

// M21 — a staff member's availability: a recurring week, or one specific date. The handler keeps its own messages.
const AvailabilityBody = z.object({
  replace_recurring: zFlag.nullish(),
  recurring: z.array(z.unknown()).nullish(),
  /** TEAM-8 — the stored repeating rows this screen was showing (GET's `seen`), and the days the person did not touch. */
  seen: z.array(zId).nullish(),
  untouched: z.array(z.number().int().min(0).max(6)).nullish(),
  specific_date: z.string().nullish(),
  unavailable_from: z.string().nullish(),
  unavailable_until: z.string().nullish(),
  reason: z.string().nullish(),
}).passthrough()

async function _GET(_req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServerSupabaseClient()
  const { data, error } = await supabase.from('staff_availability')
    .select('*').eq('staff_member_id', identity.staff_member_id)
    .order('day_of_week', { ascending: true })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // TEAM-7 — where a request can be kept, the week shown is the one they last asked for; a week turned down shows the days that still stand.
  const rows = (data ?? []) as StoredAvailability[], weekly = rows.filter(r => r.is_recurring), asked = weekly.filter(r => r.status === 'pending')
  return NextResponse.json({
    availability: [...rows.filter(r => !r.is_recurring), ...(asked.length ? asked : weekly.filter(availabilityCounts))], asks: await availabilityIsAsked(), seen: weekly.map(r => r.id),
    week: asked.length ? 'waiting' : weekly.some(r => r.status === 'declined') ? 'declined' : null,
    // TEAM-8 — the days that count now, and the ones turned down, so each day can say where it stands.
    standing: weekly.filter(availabilityCounts), declined: weekly.filter(r => r.status === 'declined'), today: venueToday(await resolveBusinessTimezone(identity.business_id)),
  })
}

async function _POST(req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, AvailabilityBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const supabase = createServerSupabaseClient()

  // Where the database can hold a request, what they save waits for the owner (availability-requests.ts). Otherwise it counts at once, as it always has.
  const asks = await availabilityIsAsked(), waits = asks ? { status: 'pending' } : {}
  const timezone = await resolveBusinessTimezone(identity.business_id)
  if (body.replace_recurring === true && Array.isArray(body.recurring)) {
    // TEAM-2 — days and times are checked before anything is written: a day 9 or a finish before the start used to be stored.
    const days = checkRecurring(body.recurring as Array<Record<string, unknown>>)
    if (!days.ok) return NextResponse.json({ error: days.error }, { status: 400 })
    // TEAM-1 — neither write was checked, so a week that was wiped and not re-saved answered ok. New rows first, old ones after.
    const { data: old, error: oldErr } = await supabase.from('staff_availability').select('*').eq('staff_member_id', identity.staff_member_id).eq('is_recurring', true)
    if (oldErr) return NextResponse.json({ error: oldErr.message }, { status: 500 })
    const stored = (old ?? []) as StoredAvailability[], pending = stored.filter(r => r.status === 'pending'), shown = pending.length ? pending : stored.filter(availabilityCounts)
    const may = mayReplaceWeek(body.seen ? stored : shown, days.rows, body.seen ? body.seen.map(String) : null)
    if (!may.ok) return NextResponse.json({ error: may.error }, { status: 409 })
    // A day can hold two stretches and the screen shows one. A day the person left alone is put back exactly as it was stored.
    const left = body.seen ? body.untouched ?? [] : [], asIs = shown.filter(r => left.includes(Number(r.day_of_week)))
    const week = [...days.rows.filter(r => !asIs.some(a => a.day_of_week === r.day_of_week)), ...asIs.map(r => ({ day_of_week: Number(r.day_of_week), unavailable_from: r.unavailable_from ?? null, unavailable_until: r.unavailable_until ?? null, reason: r.reason }))]
    // Back to the days already agreed: there is nothing to ask, so what was waiting is taken back and the agreed week stays.
    const agreed = asks && week.length > 0 && sameWeek(week, stored.filter(availabilityCounts))
    if (week.length > 0 && !agreed) {
      const { error: addErr } = await supabase.from('staff_availability').insert(
        week.map(r => ({
          business_id: identity.business_id,
          staff_member_id: identity.staff_member_id,
          day_of_week: r.day_of_week,
          unavailable_from: r.unavailable_from,
          unavailable_until: r.unavailable_until,
          reason: r.reason,
          is_recurring: true,
          ...waits,
        }))
      )
      if (addErr) return NextResponse.json({ error: addErr.message }, { status: 500 })
    }
    // An empty week makes them free on more days, so nobody has to agree to it. Otherwise the approved week stands until the owner says yes.
    const drop = stored.filter(o => !asks || !week.length || !availabilityCounts(o)).map(o => o.id)
    if (drop.length) {
      const { error: delErr } = await supabase.from('staff_availability').delete().eq('staff_member_id', identity.staff_member_id).in('id', drop)
      if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true, waiting: asks && week.length > 0 && !agreed, lands_on: await landsOn(identity.staff_member_id, identity.business_id, week.map(r => ({ staff_member_id: identity.staff_member_id, specific_date: null, ...r })), timezone) })
  }

  const one = checkOneOff(body, venueToday(timezone))
  if (!one.ok) return NextResponse.json({ error: one.error }, { status: 400 })
  // The same day and times saved twice is one entry, not two.
  const { data: same, error: sameErr } = await supabase.from('staff_availability').select('*').eq('staff_member_id', identity.staff_member_id).eq('is_recurring', false).eq('specific_date', one.row.specific_date)
  if (sameErr) return NextResponse.json({ error: sameErr.message }, { status: 500 })
  const hm = (v: unknown) => (v ? String(v).slice(0, 5) : null)
  const dup = ((same ?? []) as Array<{ id: string; unavailable_from: string | null; unavailable_until: string | null }>).find(r => (r as { status?: string | null }).status !== 'declined' && hm(r.unavailable_from) === one.row.unavailable_from && hm(r.unavailable_until) === one.row.unavailable_until)
  const hit = await landsOn(identity.staff_member_id, identity.business_id, [{ staff_member_id: identity.staff_member_id, day_of_week: null, ...one.row }], timezone)
  if (dup) return NextResponse.json({ ok: true, id: dup.id, waiting: (dup as { status?: string | null }).status === 'pending', lands_on: hit })

  const { data, error } = await supabase.from('staff_availability').insert({
    business_id: identity.business_id,
    staff_member_id: identity.staff_member_id,
    ...one.row,
    is_recurring: false,
    ...waits,
  }).select('id').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, id: (data as { id: string }).id, waiting: asks, lands_on: hit }, { status: 201 })
}

/** TEAM-2 — take back a one-off "can't work". Their own entry only, and only a one-off: the repeating week is saved as a whole above. */
async function _DELETE(req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, RemoveBody)
  if ('error' in parsed) return parsed.error
  const supabase = createServerSupabaseClient()
  const { data, error } = await supabase.from('staff_availability').delete().eq('id', parsed.data.id).eq('staff_member_id', identity.staff_member_id).eq('is_recurring', false).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!(data ?? []).length) return NextResponse.json({ error: 'That entry has already gone.' }, { status: 404 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/portal/availability', _GET)
export const POST = withErrorCapture('staff/portal/availability', _POST)
export const DELETE = withErrorCapture('staff/portal/availability', _DELETE)
