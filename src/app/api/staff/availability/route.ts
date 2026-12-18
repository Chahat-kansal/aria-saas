export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { getBid } from '@/lib/auth/get-bid'
import { z } from 'zod'
import { validateBody, zId, zNumeric, zFlag } from '@/lib/api/validate'

// M21 — one staff member's availability for one weekday. The handler keeps its own defaults.
const AvailabilityBody = z.object({
  staff_member_id: zId.nullish(),
  day_of_week: zNumeric.nullish(),
  available: zFlag.nullish(),
  start_time: z.string().nullish(),
  end_time: z.string().nullish(),
  notes: z.string().nullish(),
}).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ availability: [] })
  const { data } = await supabaseAdmin.from('staff_availability')
    .select('*, staff_members(first_name, last_name)')
    .eq('business_id', bid)
    .order('day_of_week')
  const result = (data ?? []).map((a: any) => ({
    ...a, staff_name: a.staff_members ? `${a.staff_members.first_name} ${a.staff_members.last_name}` : null, staff_members: undefined,
  }))
  return NextResponse.json({ availability: result })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 })
  const parsed = await validateBody(req, AvailabilityBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { staff_member_id, day_of_week, available, start_time, end_time, notes } = body
  // LIVE-REPAIR-4 A6 — the upsert runs as supabaseAdmin and conflicts on (staff_member_id,
  // day_of_week), so an unchecked id could overwrite (and re-home) another business's row.
  if (!staff_member_id) return NextResponse.json({ error: 'staff_member_id required' }, { status: 400 })
  const { data: member, error: memberErr } = await supabaseAdmin.from('staff_members')
    .select('id').eq('id', staff_member_id).eq('business_id', bid).maybeSingle()
  if (memberErr) return NextResponse.json({ error: memberErr.message }, { status: 500 })
  if (!member) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
  const { data, error } = await supabaseAdmin.from('staff_availability').upsert(
    { business_id: bid, staff_member_id, day_of_week, available: available ?? true, start_time: start_time || null, end_time: end_time || null, notes: notes || null },
    { onConflict: 'staff_member_id,day_of_week' }
  ).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ availability: data })
}

export const GET = withErrorCapture('staff/availability', _GET)
export const POST = withErrorCapture('staff/availability', _POST)
