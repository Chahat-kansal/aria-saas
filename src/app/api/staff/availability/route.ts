export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
import { ownerRoute } from '@/lib/staff/team-actor'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, zNumeric, zFlag } from '@/lib/api/validate'
import { availabilityCounts } from '@/lib/staff/roster-shape'
import { checkOneOff } from '@/lib/staff/availability-rules'
import { venueToday } from '@/lib/staff/schedule-week'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'

// M21 — one staff member's availability for one weekday. The handler keeps its own defaults.
const AvailabilityBody = z.object({
  staff_member_id: zId.nullish(),
  day_of_week: zNumeric.nullish(),
  available: zFlag.nullish(),
  start_time: z.string().nullish(),
  end_time: z.string().nullish(),
  notes: z.string().nullish(),
  /** TEAM-7 — one date only, from the roster: they can't work then. Their usual week is not touched. */
  specific_date: z.string().nullish(),
}).passthrough()

async function _GET(req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied.status === 400 ? NextResponse.json({ availability: [] }) : g.denied
  const { bid } = g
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
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid } = g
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
  if (body.specific_date) {
    // The same row, by the same rule, as the staff app writes for a one-off: a date, no weekday, not repeating.
    const one = checkOneOff({ specific_date: body.specific_date, unavailable_from: start_time, unavailable_until: end_time, reason: notes }, venueToday(await resolveBusinessTimezone(bid)))
    if (!one.ok) return NextResponse.json({ error: one.error }, { status: 400 })
    const { data: had, error: hadErr } = await supabaseAdmin.from('staff_availability').select('*').eq('business_id', bid).eq('staff_member_id', staff_member_id).eq('is_recurring', false).eq('specific_date', one.row.specific_date).limit(20)
    if (hadErr) return NextResponse.json({ error: hadErr.message }, { status: 500 })
    const hm = (v: string | null) => (v ? v.slice(0, 5) : null), dup = (had ?? []).find(r => availabilityCounts(r as { status?: string | null }) && hm(r.unavailable_from) === one.row.unavailable_from && hm(r.unavailable_until) === one.row.unavailable_until)
    if (dup) return NextResponse.json({ availability: dup, rows: [dup] })
    const { data: made, error: madeErr } = await supabaseAdmin.from('staff_availability').insert({ business_id: bid, staff_member_id, ...one.row, is_recurring: false }).select()
    if (madeErr) return NextResponse.json({ error: madeErr.message }, { status: 500 })
    return NextResponse.json({ availability: made?.[0] ?? null, rows: made ?? [] })
  }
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
  const { data: all, error: oldErr } = await supabaseAdmin.from('staff_availability').select('*').eq('business_id', bid).eq('staff_member_id', staff_member_id).eq('day_of_week', day).eq('is_recurring', true)
  if (oldErr) return NextResponse.json({ error: oldErr.message }, { status: 500 })
  // A request still waiting for that day is left for the owner to answer in the inbox.
  const old = (all ?? []).filter(r => availabilityCounts(r as { status?: string | null }))
  let saved: unknown[] = []
  if (blocked.length) {
    const { data, error } = await supabaseAdmin.from('staff_availability').insert(blocked.map(([a, b]) => ({ business_id: bid, staff_member_id, day_of_week: day, unavailable_from: a, unavailable_until: b, reason: notes || null, is_recurring: true }))).select()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    saved = data ?? []
  }
  if (old.length) {
    const { error } = await supabaseAdmin.from('staff_availability').delete().eq('business_id', bid).in('id', old.map(o => o.id))
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ availability: saved[0] ?? null, rows: saved })
}

export const GET = withErrorCapture('staff/availability', _GET)
export const POST = withErrorCapture('staff/availability', _POST)
