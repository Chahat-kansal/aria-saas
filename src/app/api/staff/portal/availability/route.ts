export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { z } from 'zod'
import { validateOptionalBody, zFlag } from '@/lib/api/validate'

// M21 — a staff member's availability: a recurring week, or one specific date. The handler keeps its own messages.
const AvailabilityBody = z.object({
  replace_recurring: zFlag.nullish(),
  recurring: z.array(z.unknown()).nullish(),
  specific_date: z.string().nullish(),
  unavailable_from: z.string().nullish(),
  unavailable_until: z.string().nullish(),
  reason: z.string().nullish(),
}).passthrough()

async function _GET(_req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServerSupabaseClient()
  const { data } = await supabase.from('staff_availability')
    .select('*').eq('staff_member_id', identity.staff_member_id)
    .order('day_of_week', { ascending: true })
  return NextResponse.json({ availability: data ?? [] })
}

async function _POST(req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, AvailabilityBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const supabase = createServerSupabaseClient()

  if (body.replace_recurring === true && Array.isArray(body.recurring)) {
    // TEAM-1 — neither write was checked, so a week that was wiped and not re-saved answered ok. New rows first, old ones after.
    const { data: old, error: oldErr } = await supabase.from('staff_availability').select('id').eq('staff_member_id', identity.staff_member_id).eq('is_recurring', true)
    if (oldErr) return NextResponse.json({ error: oldErr.message }, { status: 500 })
    if (body.recurring.length > 0) {
      const { error: addErr } = await supabase.from('staff_availability').insert(
        (body.recurring as Array<Record<string, unknown>>).map((r: Record<string, unknown>) => ({
          business_id: identity.business_id,
          staff_member_id: identity.staff_member_id,
          day_of_week: r.day_of_week != null ? Number(r.day_of_week) : null,
          unavailable_from: r.unavailable_from ?? null,
          unavailable_until: r.unavailable_until ?? null,
          reason: r.reason ? String(r.reason) : null,
          is_recurring: true,
        }))
      )
      if (addErr) return NextResponse.json({ error: addErr.message }, { status: 500 })
    }
    if (old?.length) {
      const { error: delErr } = await supabase.from('staff_availability').delete().eq('staff_member_id', identity.staff_member_id).in('id', old.map(o => o.id))
      if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  }

  const specificDate = body.specific_date ? String(body.specific_date) : null
  if (!specificDate) return NextResponse.json({ error: 'specific_date required for one-off' }, { status: 400 })

  const { data, error } = await supabase.from('staff_availability').insert({
    business_id: identity.business_id,
    staff_member_id: identity.staff_member_id,
    specific_date: specificDate,
    unavailable_from: body.unavailable_from ?? null,
    unavailable_until: body.unavailable_until ?? null,
    reason: body.reason ? String(body.reason) : null,
    is_recurring: false,
  }).select('id').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, id: (data as { id: string }).id }, { status: 201 })
}

export const GET = withErrorCapture('staff/portal/availability', _GET)
export const POST = withErrorCapture('staff/portal/availability', _POST)
