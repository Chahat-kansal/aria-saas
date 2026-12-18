export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { getReorderSchedule, upsertReorderSchedule } from '@/lib/orders/queries'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag, zNumeric } from '@/lib/api/validate'

// LIVE-REPAIR-5 A3 — upsertReorderSchedule now writes only REORDER_SCHEDULE_WRITABLE.
const ScheduleBody = z.object({
  enabled: zFlag.nullish(),
  day_of_week: zNumeric.nullish(),
  hour_utc: zNumeric.nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ schedule: null })

  const schedule = await getReorderSchedule(supabase, bid)
  return NextResponse.json({ schedule })
}

async function _POST(req: NextRequest) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'no_business' }, { status: 404 })

  const parsed = await validateBody(req, ScheduleBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data as Record<string, any> // the helper allow-lists the columns
  const schedule = await upsertReorderSchedule(supabase, bid, body)
  if (!schedule) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
  return NextResponse.json({ schedule })
}

export const GET = withErrorCapture('pos/orders/schedule', _GET)
export const POST = withErrorCapture('pos/orders/schedule', _POST)
