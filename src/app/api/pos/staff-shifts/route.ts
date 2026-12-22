export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { shiftInstant } from '@/lib/staff/roster-shape'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ from: z.string().optional(), id: z.string().optional(), to: z.string().optional() }).passthrough()

// LIVE-REPAIR-5 A4 — PATCH (service role) used `.update(body)`, so a request could rewrite id,
// business_id or created_at. Writable = live staff_shifts columns (18 Dec 2026) minus those three.
const STAFF_SHIFT_WRITABLE = [
  'outlet_id', 'staff_id', 'start_time', 'end_time', 'role', 'status', 'notes', 'staff_member_id',
  'area_id', 'break_minutes', 'cost_cents', 'is_recurring', 'recurrence_rule', 'confirmed_by_staff',
  'ai_generated', 'updated_at', 'shift_date', 'staff_name',
] as const
const StaffShiftPatchBody = z.object({}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ shifts: [] })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const from = searchParams.get('from') ?? new Date().toISOString().slice(0, 10)
  const to = searchParams.get('to') ?? from

  const { data, error } = await supabaseAdmin
    .from('staff_shifts')
    .select('id, staff_member_id, staff_name, shift_date, start_time, end_time, role, status, notes, ai_generated, break_minutes')
    .eq('business_id', bid)
    .gte('shift_date', from)
    .lte('shift_date', to)
    .order('shift_date')
    .order('start_time')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // TEAM-1 — a filled open shift now lives on the roster; showing both would show the person twice.
  return NextResponse.json({ shifts: (data ?? []).filter(s => s.status !== 'filled') })
}

// ROSTER-ONE — staff_shifts.start_time is timestamptz. A bare '2026-12-28T09:00:00' was stored as 9 am UTC, so
// a 9 am Melbourne shift was 8 pm to every reader that treats it as an instant (staff portal, late-staff
// check, wage cost). The typed time is the venue's.
function toTimestamp(date: string, time: string, timezone: string): string {
  if (!time) return shiftInstant(`${date}T09:00`, timezone).toISOString()
  if (time.includes('T')) return shiftInstant(time, timezone).toISOString()
  return shiftInstant(`${date}T${time.slice(0, 5)}`, timezone).toISOString()
}
const HHMM = /^(([01]\d|2[0-3]):[0-5]\d|\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d)/

async function _POST(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const body = await req.json()
  const shifts = Array.isArray(body) ? body : [body]
  const timezone = await resolveBusinessTimezone(bid)
  const badTime = (t: unknown) => t != null && t !== '' && !HHMM.test(String(t))
  if (shifts.some((s: Record<string, unknown>) => !/^\d{4}-\d{2}-\d{2}$/.test(String(s?.shift_date ?? '')) || badTime(s.start_time) || badTime(s.end_time))) {
    return NextResponse.json({ error: 'Each shift needs a date, and times like 09:00' }, { status: 400 })
  }
  // TEAM-1 — the Schedule tab sends a typed name and nothing else, so the shift belonged to nobody and the person never saw it.
  const { data: team, error: teamErr } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name').eq('business_id', bid).eq('status', 'active')
  if (teamErr) return NextResponse.json({ error: teamErr.message }, { status: 500 })
  const people = (team ?? []) as Array<{ id: string; first_name: string; last_name: string; preferred_name: string | null }>
  const whoIs = (s: Record<string, unknown>): string | null => {
    if (s.staff_member_id) return people.some(p => p.id === s.staff_member_id) ? String(s.staff_member_id) : null
    const typed = String(s.staff_name ?? '').trim().toLowerCase()
    const full = people.filter(p => `${p.first_name} ${p.last_name}`.trim().toLowerCase() === typed)
    const hit = full.length ? full : people.filter(p => [p.first_name, p.preferred_name].some(n => n?.trim().toLowerCase() === typed))
    return hit.length === 1 ? hit[0].id : null
  }
  const stranger = shifts.find((s: Record<string, unknown>) => (s.staff_member_id || s.staff_name) && !whoIs(s)) as Record<string, unknown> | undefined
  if (stranger) return NextResponse.json({ error: `No one on the active team matches "${String(stranger.staff_name ?? 'that person')}". Use their full name as it is on the Team tab.` }, { status: 400 })
  const rows = shifts.map((s: Record<string, unknown>) => ({
    business_id: bid,
    staff_member_id: whoIs(s),
    staff_name: s.staff_name ?? null,
    shift_date: s.shift_date,
    start_time: toTimestamp(s.shift_date as string, String(s.start_time ?? ''), timezone),
    end_time: toTimestamp(s.shift_date as string, String(s.end_time ?? ''), timezone),
    role: s.role ?? 'staff',
    status: s.status ?? 'scheduled',
    notes: s.notes ?? null,
    ai_generated: s.ai_generated ?? false,
    break_minutes: s.break_minutes ?? 0,
  }))

  const { data, error } = await supabaseAdmin.from('staff_shifts').insert(rows).select()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ shifts: data })
}

async function _PATCH(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const parsed = await validateBody(req, StaffShiftPatchBody)
  if ('error' in parsed) return parsed.error
  const raw = parsed.data as Record<string, unknown>
  const body: Record<string, unknown> = {}
  for (const k of STAFF_SHIFT_WRITABLE) if (k in raw) body[k] = raw[k]
  // ROSTER-ONE — the same rule as POST: a time with no zone is the venue's.
  for (const k of ['start_time', 'end_time']) {
    if (typeof body[k] === 'string' && HHMM.test(body[k]) && body[k].includes('T')) body[k] = shiftInstant(body[k], await resolveBusinessTimezone(bid)).toISOString()
  }
  if (Object.keys(body).length === 0) return NextResponse.json({ error: 'No writable fields' }, { status: 400 })
  const { error } = await supabaseAdmin.from('staff_shifts').update(body).eq('id', id).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

async function _DELETE(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  await supabaseAdmin.from('staff_shifts').delete().eq('id', id).eq('business_id', bid)
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('pos/staff-shifts', _GET)
export const POST = withBusinessContext('pos/staff-shifts', _POST)
export const PATCH = withBusinessContext('pos/staff-shifts', _PATCH)
export const DELETE = withBusinessContext('pos/staff-shifts', _DELETE)
