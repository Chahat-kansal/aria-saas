export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/**
 * TEAM-3 — the leave calendar: who is away or asking, the dates the owner blocked out, public holidays, and for every
 * waiting request the things worth knowing before saying yes. Reads only; POST edits the owner's blocked-out dates.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { addDaysYmd } from '@/lib/date-au'
import { auPublicHolidaysFor } from '@/lib/au-public-holidays'
import { teamGate } from '@/lib/staff/team-actor'
import { loadTeamRules, saveTeamRules } from '@/lib/staff/team-rules'
import { leaveWarnings, type CalLeave } from '@/lib/staff/leave-calendar'
import { loadLeaveBalances } from '@/lib/staff/leave-balance'
import { loadTeamDays } from '@/lib/staff/rostered'
import { loadAwardContext } from '@/lib/staff/roster'
import { venueToday } from '@/lib/staff/schedule-week'
import { leaveToShown } from '@/lib/staff/leave-status'

const YMD = /^\d{4}-\d{2}-\d{2}$/
const RouteQuery = z.object({ from: z.string().optional(), to: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const g = await teamGate('approve_leave')
  if ('denied' in g) return g.denied
  const bid = g.actor.businessId
  const ctx = await loadAwardContext(bid), tz = ctx.timezone as string, today = venueToday(tz)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const sp = qp.params
  const from = YMD.test(sp.get('from') ?? '') ? sp.get('from')! : today.slice(0, 8) + '01'
  const to = YMD.test(sp.get('to') ?? '') && sp.get('to')! >= from ? sp.get('to')! : addDaysYmd(from, 41)
  const [leaveQ, staffQ, rules, balances] = await Promise.all([
    // Everything in the window, plus every waiting request wherever it falls.
    supabaseAdmin.from('staff_leave').select('id,staff_id,staff_name,leave_type,start_date,end_date,days_taken,status').eq('business_id', bid).in('status', ['pending', 'approved']).gte('end_date', addDaysYmd(today, -60)).order('start_date').limit(1000),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,position,status').eq('business_id', bid).in('status', ['active', 'probation', 'on_leave']),
    loadTeamRules(bid),
    loadLeaveBalances(bid),
  ])
  if (leaveQ.error) return NextResponse.json({ error: leaveQ.error.message }, { status: 500 })
  if (staffQ.error) return NextResponse.json({ error: staffQ.error.message }, { status: 500 })
  const people = new Map(((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string; position: string | null }>).map(p => [p.id, p]))
  const rows: CalLeave[] = ((leaveQ.data ?? []) as Array<Record<string, unknown>>).filter(l => Number(l.days_taken) >= 0 || l.days_taken == null).map(l => {
    const p = people.get(String(l.staff_id))
    return { id: String(l.id), staff_id: String(l.staff_id), name: p ? `${p.first_name} ${p.last_name}`.trim() : String(l.staff_name ?? 'Former staff'), position: p?.position ?? null, leave_type: String(l.leave_type), start_date: String(l.start_date), end_date: String(l.end_date), status: String(l.status), days_taken: l.days_taken == null ? null : Number(l.days_taken) }
  })
  const waiting = rows.filter(r => r.status === 'pending')
  const span = waiting.reduce((m, r) => ({ from: r.start_date < m.from ? r.start_date : m.from, to: r.end_date > m.to ? r.end_date : m.to }), { from, to })
  const team = await loadTeamDays(bid, span.from, span.to, tz)
  const shifts = team.shifts.filter(s => s.published)
  const left = (r: CalLeave) => balances.find(b => b.staff_member_id === r.staff_id && b.leave_type === (r.leave_type === 'personal' ? 'sick' : r.leave_type))?.remaining_days ?? null
  return NextResponse.json({
    today, from, to,
    leave: rows.filter(r => r.status === 'pending' || (r.start_date <= to && r.end_date >= from)).map(r => leaveToShown({ ...r, warnings: r.status === 'pending' ? leaveWarnings(r, { rules, others: rows, shifts, team_size: people.size, remaining_days: left(r) }) : [] })),
    blackouts: rules.leave_blackouts,
    holidays: auPublicHolidaysFor(ctx.state).filter(h => h.date >= from && h.date <= to),
    can_edit_blackouts: g.actor.kind === 'owner',
  })
}

const Body = z.object({ action: z.enum(['add_blackout', 'remove_blackout']), from: z.string().optional(), to: z.string().optional(), reason: z.string().max(120).optional(), id: z.string().optional() })

async function _POST(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, cur = await loadTeamRules(g.actor.businessId)
  if (b.action === 'remove_blackout') {
    const rules = await saveTeamRules(g.actor.businessId, { leave_blackouts: cur.leave_blackouts.filter(x => x.id !== b.id) })
    return NextResponse.json({ ok: true, blackouts: rules.leave_blackouts })
  }
  if (!YMD.test(b.from ?? '') || !YMD.test(b.to ?? '') || b.from! > b.to!) return NextResponse.json({ error: 'Pick the first and last day to block out.' }, { status: 400 })
  if (cur.leave_blackouts.length >= 50) return NextResponse.json({ error: 'That is a lot of blocked-out dates. Remove an old one first.' }, { status: 400 })
  const rules = await saveTeamRules(g.actor.businessId, { leave_blackouts: [...cur.leave_blackouts, { id: `${b.from}_${b.to}_${Date.now().toString(36)}`, from: b.from!, to: b.to!, reason: (b.reason ?? '').trim() }] })
  return NextResponse.json({ ok: true, blackouts: rules.leave_blackouts })
}

export const GET = withErrorCapture('staff/leave/calendar', _GET)
export const POST = withErrorCapture('staff/leave/calendar', _POST)
