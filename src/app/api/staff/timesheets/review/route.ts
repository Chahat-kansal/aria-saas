export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { hidePay, logTeamUse, routeGate } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { getBid } from '@/lib/auth/get-bid'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { mondayOf, venueToday } from '@/lib/staff/schedule-week'
import { overtimeAhead } from '@/lib/staff/roster-check'
import { loadTeamRules } from '@/lib/staff/team-rules'
import { loadCheckedDays } from '@/lib/staff/timesheet-check-load'
import { periodForWeek } from '@/lib/staff/payroll-periods'
import { z } from 'zod'
import { validateBody, validateQuery, zId } from '@/lib/api/validate'

const RouteQuery = z.object({ week_start: z.string().optional() }).passthrough()
const ApproveBody = z.object({ week_start: z.string(), ids: z.array(zId) }).passthrough()
const YMD = /^\d{4}-\d{2}-\d{2}$/

async function _GET(req: Request) {
  // TEAM-3 — the owner as before, or a staff member the owner has let approve timesheets (team-actor.ts).
  const g = await routeGate('approve_timesheets')
  if ('denied' in g) return g.denied
  const { db: supabase, user, bid, actor } = g
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const w = qp.params.get('week_start') ?? ''
  if (!YMD.test(w)) return NextResponse.json({ error: 'week_start required' }, { status: 400 })
  const from = mondayOf(w), r = await loadCheckedDays(bid, from, addDaysYmd(from, 6))
  const waiting = r.sheets.filter(s => !s.approved)
  // TEAM-3 — overtime said before it happens: hours already clocked this week plus published shifts still to come.
  const today = venueToday(r.pay.timezone), worked: Record<string, number> = {}
  for (const k of r.sheets) if (k.staff_member_id && k.hours != null) worked[k.staff_member_id] = (worked[k.staff_member_id] ?? 0) + k.hours
  const clockedDays = new Set(r.sheets.map(k => k.staff_member_id + k.date))
  const coming = r.team.shifts.filter(x => x.published && x.start_time.slice(0, 10) >= today && x.start_time.slice(0, 10) >= from && x.start_time.slice(0, 10) <= addDaysYmd(from, 6) && !clockedDays.has(x.staff_member_id + x.start_time.slice(0, 10)))
  const names = new Map<string, string>([...r.sheets.filter(k => k.staff_member_id).map(k => [k.staff_member_id as string, k.name] as [string, string]), ...coming.map(x => [x.staff_member_id, x.staff_name] as [string, string])])
  const ahead = overtimeAhead([...names].map(([id, name]) => ({ id, name })), worked, coming.map(x => ({ id: x.id, staff_member_id: x.staff_member_id, start_time: x.start_time, end_time: x.end_time, break_minutes: x.break_minutes })))
  const rules = await loadTeamRules(bid)
  return NextResponse.json(hidePay(actor, { week_start: from, roster_published: r.roster_published, sheets: r.sheets, /* TEAM-7 — rostered, finished, never clocked in */ absent: r.absent, /* job 9 */ period: { ...(await periodForWeek(bid, from)), can_close: actor.kind === 'owner' }, clean: waiting.filter(s => s.clean).map(s => s.id), /* TEAM-8 — approved hours the person says are wrong still need an answer */ look: r.sheets.filter(s => (s.approved ? s.issues.some(i => i.kind === 'wrong') : s.issues.length)).map(s => s.id), running: waiting.filter(s => s.running).length, own_staff_member_id: actor.staffId, ahead, rules: { auto_approve: rules.timesheet_auto_approve, tolerance_min: rules.timesheet_tolerance_min, can_change: actor.kind === 'owner' } }))
}

/** Approves the ones that are still clean at this moment. A sheet that changed since the page was drawn is left for the owner. */
async function _POST(req: Request) {
  // TEAM-3 — the owner as before, or a staff member the owner has let approve timesheets (team-actor.ts).
  const g = await routeGate('approve_timesheets')
  if ('denied' in g) return g.denied
  const { db: supabase, user, bid, actor } = g
  const parsed = await validateBody(req, ApproveBody)
  if ('error' in parsed) return parsed.error
  if (!YMD.test(parsed.data.week_start)) return NextResponse.json({ error: 'week_start required' }, { status: 400 })
  const from = mondayOf(parsed.data.week_start), asked = new Set(parsed.data.ids.map(String))
  const { sheets } = await loadCheckedDays(bid, from, addDaysYmd(from, 6))
  // TEAM-3 — a manager never approves their own timesheet: it is left for the owner.
  const ids = sheets.filter(s => asked.has(s.id) && s.clean && !s.approved && !(actor.kind === 'manager' && s.staff_member_id === actor.staffId)).map(s => s.id)
  if (ids.length) { const refused = await logTeamUse(actor, 'approve_timesheets', `Approved ${ids.length} clean ${ids.length === 1 ? 'timesheet' : 'timesheets'} for the week of ${from}`, { type: 'pos_timesheets' }, { ids }); if (refused) return refused }
  if (!ids.length) return NextResponse.json({ ok: true, approved: 0, held: asked.size })
  const at = new Date().toISOString()
  const { data, error } = await supabaseAdmin.from('pos_timesheets').update({ approved: true, approved_by: user.id, approved_at: at, status: 'approved', updated_at: at })
    .eq('business_id', bid).in('id', ids).not('clock_out', 'is', null).eq('approved', false).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, approved: data?.length ?? 0, held: asked.size - (data?.length ?? 0) })
}

export const GET = withErrorCapture('staff/timesheets/review', _GET)
export const POST = withErrorCapture('staff/timesheets/review', _POST)
