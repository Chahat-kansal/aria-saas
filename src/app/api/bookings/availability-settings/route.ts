export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { userCanUseBusiness } from '@/lib/auth/get-bid'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zNumeric, zFlag, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 B6 — owner saves one weekday's booking hours. Every field nullish: the handler writes what it gets.
const AvailabilityBody = z.object({
  day_of_week: zNumeric.nullish(), start_time: z.string().nullish(), end_time: z.string().nullish(),
  is_available: zFlag.nullish(), buffer_minutes: zNumeric.nullish(), max_bookings_per_day: zNumeric.nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const requestedBid = searchParams.get('business_id')
  const bid = requestedBid ?? await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ availability: [] })
  // FIX-AUTHZ-SWEEP-1 (20 Dec 2026) — the read below is on the ADMIN client, so a caller-supplied
  // business_id returned any business's availability rows. It must be one this user can use.
  if (requestedBid && !(await userCanUseBusiness(user.id, requestedBid))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const { data } = await supabaseAdmin
    .from('booking_availability')
    .select('id,day_of_week,start_time,end_time,is_available,buffer_minutes,max_bookings_per_day')
    .eq('business_id', bid)
    .order('day_of_week')

  return NextResponse.json({ availability: data ?? [] })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 })

  const bodyParse = await validateBody(req, AvailabilityBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as { day_of_week: number; start_time: string; end_time: string; is_available: boolean; buffer_minutes?: number; max_bookings_per_day?: number }
  const { day_of_week, start_time, end_time, is_available, buffer_minutes, max_bookings_per_day } = body

  if (day_of_week === undefined) return NextResponse.json({ error: 'day_of_week required' }, { status: 400 })

  const { data, error } = await supabaseAdmin
    .from('booking_availability')
    .upsert({
      business_id: bid, day_of_week,
      start_time: start_time ?? '09:00',
      end_time: end_time ?? '17:00',
      is_available: is_available ?? true,
      buffer_minutes: buffer_minutes ?? 15,
      max_bookings_per_day: max_bookings_per_day ?? null,
    }, { onConflict: 'business_id,day_of_week' })
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ availability: data })
}

export const GET  = withErrorCapture('bookings/availability-settings', _GET)
export const POST = withErrorCapture('bookings/availability-settings', _POST)
