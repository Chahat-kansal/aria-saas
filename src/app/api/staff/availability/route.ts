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
  const { data, error } = await supabaseAdmin.from('staff_availability')
    .select('*, staff_members(first_name, last_name)')
    .eq('business_id', bid)
    .order('day_of_week')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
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
  const day = Number(day_of_week)
  if (day_of_week == null || !Number.isInteger(day) || day < 0 || day > 6) return NextResponse.json({ error: 'day_of_week must be 0 (Sunday) to 6 (Saturday)' }, { status: 400 })
  // TEAM-1 — the table holds when someone CAN'T work: unavailable_from, unavailable_until, reason. This wrote available, start_time,
  // end_time and notes (none exist) on a unique key that does not exist either, so it always failed.
  const canWork = !(available === false || available === 'false' || available === 0 || available === '0')
  const HM = /^([01]\d|2[0-3]):[0-5]\d/
  for (const t of [start_time, end_time]) if (t && !HM.test(t)) return NextResponse.json({ error: 'Times look like 09:00' }, { status: 400 })
  const from = start_time?.slice(0, 5) || null, until = end_time?.slice(0, 5) || null
  if (from && until && until <= from) return NextResponse.json({ error: 'The end time has to be after the start time.' }, { status: 400 })
  const blocked: Array<[string | null, string | null]> = canWork
    ? [...(from && from > '00:00' ? [['00:00', from] as [string, string]] : []), ...(until && until < '23:59' ? [[until, '23:59'] as [string, string]] : [])]
    : [[from, until]]
  // New rows first, old ones after: a failure part-way leaves the person marked as busy, never as free by mistake.
  const { data: old, error: oldErr } = await supabaseAdmin.from('staff_availability').select('id').eq('business_id', bid).eq('staff_member_id', staff_member_id).eq('day_of_week', day).eq('is_recurring', true)
  if (oldErr) return NextResponse.json({ error: oldErr.message }, { status: 500 })
  let saved: unknown[] = []
  if (blocked.length) {
    const { data, error } = await supabaseAdmin.from('staff_availability').insert(blocked.map(([a, b]) => ({ business_id: bid, staff_member_id, day_of_week: day, unavailable_from: a, unavailable_until: b, reason: notes || null, is_recurring: true }))).select()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    saved = data ?? []
  }
  if (old?.length) {
    const { error } = await supabaseAdmin.from('staff_availability').delete().eq('business_id', bid).in('id', old.map(o => o.id))
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ availability: saved[0] ?? null, rows: saved })
}

export const GET = withErrorCapture('staff/availability', _GET)
export const POST = withErrorCapture('staff/availability', _POST)
