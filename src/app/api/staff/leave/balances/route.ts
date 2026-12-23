export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { getBid } from '@/lib/auth/get-bid'
import { loadLeaveOverview, setLeaveBalance } from '@/lib/staff/leave-balance'
import { LONG_SERVICE_NOTE, NES_LEAVE, accrualStatus, dayHoursOf, weekHoursOf } from '@/lib/staff/leave-accrual'
import { patchHr, readHr } from '@/lib/staff/person-hr'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueToday } from '@/lib/staff/schedule-week'
import { z } from 'zod'
import { validateBody, zId, zNumeric } from '@/lib/api/validate'

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bid = new URL(req.url).searchParams.get('business_id')
  if (!bid) return NextResponse.json({ balances: [] })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', bid).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // TEAM-1 — reading this used to invent 20 + 10 days for everyone not casual. A balance exists only once the owner sets one.
  const { data: members, error: membersErr } = await supabaseAdmin
    .from('staff_members')
    .select('id, first_name, last_name, employment_type, custom_fields, start_date')
    .eq('business_id', bid)
    .eq('status', 'active')
    .order('first_name')
  if (membersErr) return NextResponse.json({ error: membersErr.message }, { status: 500 })
  const people = (members ?? []) as Array<{ id: string; first_name: string; last_name: string; employment_type: string | null; custom_fields: unknown; start_date: string | null }>
  // TEAM-3 — balances now include what has built up since the owner's figure, with the working behind it and the cost of unused annual leave.
  const overview = await loadLeaveOverview(bid), rows = overview.balances
  const nameOf = (id: string) => { const m = people.find(p => p.id === id); return m ? `${m.first_name} ${m.last_name}`.trim() : null }
  return NextResponse.json({
    balances: rows.map(b => ({ ...b, staff_name: nameOf(b.staff_member_id) })),
    not_set: people.filter(p => p.employment_type !== 'casual' && !rows.some(b => b.staff_member_id === p.id)).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim() })),
    team: people.map(p => {
      const hr = readHr(p.custom_fields), ap = { employment_type: p.employment_type, week_hours: hr.week_hours, day_hours: hr.day_hours }
      return { id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), casual: p.employment_type === 'casual', employment_type: p.employment_type, start_date: p.start_date, builds_up: accrualStatus(p.employment_type), week_hours: weekHoursOf(ap), day_hours: dayHoursOf(ap), week_hours_set: hr.week_hours, day_hours_set: hr.day_hours }
    }),
    working: overview.working,
    liability: overview.liability,
    today: overview.set.today,
    rules: { read_on: NES_LEAVE.read_on, sources: NES_LEAVE.sources, long_service: LONG_SERVICE_NOTE },
  })
}

// TEAM-3 — as_at: the date the figure counts from (today when left out). day_hours / week_hours: the person's usual day and agreed week,
// which turn hours into days. `days` may be left out to change only those.
const BalanceBody = z.object({ staff_member_id: zId.nullish(), leave_type: z.enum(['annual', 'sick']), days: zNumeric.nullish(), as_at: z.string().nullish(), day_hours: zNumeric.nullish(), week_hours: zNumeric.nullish() }).passthrough()

async function _PUT(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const parsed = await validateBody(req, BalanceBody)
  if ('error' in parsed) return parsed.error
  const { staff_member_id, leave_type, days, as_at, day_hours, week_hours } = parsed.data, value = Number(days)
  const hasDays = days != null && String(days).trim() !== '', hasHours = (day_hours != null && String(day_hours).trim() !== '') || (week_hours != null && String(week_hours).trim() !== '')
  if (!staff_member_id || (!hasDays && !hasHours)) return NextResponse.json({ error: 'Enter the balance in days, for example 12.5' }, { status: 400 })
  if (hasDays && (!Number.isFinite(value) || value < -20 || value > 400)) return NextResponse.json({ error: 'Enter the balance in days, for example 12.5' }, { status: 400 })
  const dh = Number(day_hours), wh = Number(week_hours)
  if (day_hours != null && String(day_hours).trim() !== '' && !(dh > 0 && dh <= 12)) return NextResponse.json({ error: 'A usual day is between 1 and 12 hours.' }, { status: 400 })
  if (week_hours != null && String(week_hours).trim() !== '' && !(wh > 0 && wh <= 38)) return NextResponse.json({ error: 'Agreed weekly hours are between 1 and 38. Hours over 38 are overtime.' }, { status: 400 })
  const today = venueToday(await resolveBusinessTimezone(bid))
  if (as_at != null && as_at !== '' && (!/^\d{4}-\d{2}-\d{2}$/.test(as_at) || as_at > today || as_at < String(Number(today.slice(0, 4)) - 2) + today.slice(4))) return NextResponse.json({ error: 'Pick a date in the last two years, not in the future.' }, { status: 400 })
  const { data: member, error: memberErr } = await supabaseAdmin.from('staff_members').select('id').eq('id', staff_member_id).eq('business_id', bid).maybeSingle()
  if (memberErr) return NextResponse.json({ error: memberErr.message }, { status: 500 })
  if (!member) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
  if (hasHours) {
    const h = await patchHr(bid, String(staff_member_id), { ...(dh > 0 ? { day_hours: dh } : {}), ...(wh > 0 ? { week_hours: wh } : {}) })
    if ('error' in h) return NextResponse.json({ error: h.error }, { status: h.status })
  }
  if (!hasDays) return NextResponse.json({ ok: true })
  const r = await setLeaveBalance(bid, String(staff_member_id), leave_type, value, new Date(), as_at || today)
  return r.error ? NextResponse.json({ error: r.error }, { status: 500 }) : NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/leave/balances', _GET)
export const PUT = withErrorCapture('staff/leave/balances', _PUT)
