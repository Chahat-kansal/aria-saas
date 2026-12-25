/** TEAM-7 (bars 22 and 23) — the reads behind one person's timecard for one week. Server only; the caller has checked the business and who is asking. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { accrualPerson, baseRateCents, dayHoursOf, type PersonRow } from './leave-accrual-load'
import { loadLeaveBalances } from './leave-balance'
import { PAID_LEAVE } from './pay-extras'
import { partOf } from './time-off'
import { mondayOf } from './schedule-week'
import { loadCheckedDays } from './timesheet-check-load'
import { cardSheet, LEAVE_WORDS, mergeLines, type CardDay, type CardLine, type Timecard } from './timesheet-card'

const days = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000) + 1
const minutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))

/**
 * `viewerStaffId` = the staff record of the manager asking (null for the owner): their own timesheets cannot be changed by them.
 * null = no such person in this business.
 */
export async function loadTimecard(businessId: string, staffId: string, week: string, opts: { viewerStaffId?: string | null; now?: Date } = {}): Promise<Omit<Timecard, 'sees_pay'> | null> {
  const from = mondayOf(week), to = addDaysYmd(from, 6)
  const { data: people, error } = await supabaseAdmin.from('staff_members')
    .select('id,first_name,last_name,position,employment_type,pay_type,pay_rate_cents,pay_per_annum_cents,custom_fields,status,start_date')
    .eq('business_id', businessId).in('status', ['active', 'probation', 'on_leave'])
  if (error) throw new Error('staff_members read failed: ' + error.message)
  const nameOf = (p: { first_name: string | null; last_name: string | null }) => `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()
  const list = ((people ?? []) as Array<PersonRow & { position: string | null }>).sort((a, b) => nameOf(a).localeCompare(nameOf(b)) || String(a.id).localeCompare(String(b.id)))
  const at = list.findIndex(p => p.id === staffId), me = list[at]
  if (!me) return null

  const [checked, leaveQ, balances] = await Promise.all([
    loadCheckedDays(businessId, from, to, { staffId, now: opts.now }),
    supabaseAdmin.from('staff_leave').select('id,staff_id,start_date,end_date,leave_type,status,notes,days_taken').eq('business_id', businessId).eq('staff_id', staffId).in('status', ['approved', 'pending']).lte('start_date', to).gte('end_date', from),
    loadLeaveBalances(businessId, staffId, opts.now),
  ])
  if (leaveQ.error) throw new Error('staff_leave read failed: ' + leaveQ.error.message)
  // The old accrual job stored a credit as a one-day approved leave row; nobody is away on those days (as rostered.ts loadAbsences).
  const leaveRows = ((leaveQ.data ?? []) as Array<{ id: string; staff_id: string; start_date: string; end_date: string; leave_type: string; status: string; notes: string | null; days_taken: number | string | null }>)
    .filter(l => l.leave_type !== 'accrual' && l.notes !== 'auto-accrual').map(l => ({ ...l, part: partOf(l) }))
  const dayHours = dayHoursOf(accrualPerson(me)), rate = baseRateCents(me)
  const own = !!opts.viewerStaffId && opts.viewerStaffId === staffId
  const lockedWhy = (approved: boolean) => (approved ? 'Approved, so it cannot be changed here.' : own ? 'This is your own timesheet: the owner changes it.' : null)

  const out: CardDay[] = []
  for (let i = 0; i < 7; i++) {
    const day = addDaysYmd(from, i)
    const sheets = checked.sheets.filter(s => s.date === day).map(s => cardSheet(s, lockedWhy(s.approved)))
    const rostered = checked.team.shifts.filter(s => s.published && s.staff_member_id === staffId && s.start_time.slice(0, 10) === day)
      .map(s => ({ start: s.start_time.slice(11, 16), end: s.end_time.slice(11, 16), break_min: Number(s.break_minutes) || 0, role: s.role ?? null }))
    const leaveLines: CardLine[] = [], leave: CardDay['leave'] = []
    for (const l of leaveRows.filter(x => x.start_date <= day && x.end_date >= day)) {
      const taken = Number(l.days_taken)
      // A part-day is its own hours. A whole day is the person's usual day; unknown when that is not set.
      const hours = l.part ? +((minutes(l.part.to) - minutes(l.part.from)) / 60).toFixed(2)
        : dayHours == null ? null : +(dayHours * (Number.isFinite(taken) && taken > 0 ? taken / days(l.start_date, l.end_date) : 1)).toFixed(2)
      const name = LEAVE_WORDS[l.leave_type] ?? l.leave_type
      const paid = l.status === 'approved' && PAID_LEAVE.has(l.leave_type) && (me.employment_type === 'full_time' || me.employment_type === 'part_time')
      const why = l.status !== 'approved' ? `${name}, waiting for an answer: not paid until it is approved.`
        : !PAID_LEAVE.has(l.leave_type) ? `${name}: Aria does not pay this kind of leave by itself.`
        : !paid ? `${name}: not paid, because ${me.employment_type === 'casual' ? 'casual staff do not get paid leave' : 'their employment type is not recorded'}.`
        : hours == null ? `${name}, approved: the hours are unknown because their usual day length is not set (Leave, Balances).`
        : rate == null ? `${name}, approved: the dollars are unknown because no pay rate is on file.`
        : `${name}, approved: paid at the base rate.`
      leave.push({ id: l.id, leave_type: l.leave_type, status: l.status, hours, part: l.part ? `${l.part.from} to ${l.part.to}` : null })
      leaveLines.push({ type: 'leave', hours, pay_rate_cents: paid ? rate : null, pay_cents: paid && hours != null && rate != null ? Math.round(hours * rate) : null, reason: why })
    }
    out.push({ day, rostered, sheets, leave, total_hours: +sheets.reduce((t, s) => t + (s.hours ?? 0), 0).toFixed(2), lines: [...mergeLines(sheets.flatMap(s => s.lines)), ...leaveLines] })
  }

  // Leave balances are kept in days; hours need the person's usual day length, and are unknown without it.
  const worked = checked.sheets.filter(s => s.to != null)
  const payKnown = worked.every(s => s.pay_cents != null)
  return {
    staff: { id: me.id, name: nameOf(me), position: me.position ?? null, employment_type: me.employment_type ?? null },
    from, to, days: out,
    totals: mergeLines(out.flatMap(d => d.lines)),
    total_hours: +out.reduce((t, d) => t + d.total_hours, 0).toFixed(2),
    pay_cents: worked.length && payKnown ? worked.reduce((t, s) => t + (s.pay_cents ?? 0), 0) : null,
    balances: balances.map(b => ({ leave_type: b.leave_type, days: b.remaining_days, hours: dayHours == null ? null : +(b.remaining_days * dayHours).toFixed(2), as_at: b.as_at })),
    history: checked.sheets.flatMap(s => (s.history ?? []).map(text => ({ day: s.date, text }))),
    prev: at > 0 ? { id: list[at - 1].id, name: nameOf(list[at - 1]) } : null,
    next: at < list.length - 1 ? { id: list[at + 1].id, name: nameOf(list[at + 1]) } : null,
    roster_published: checked.roster_published,
    state: !worked.length ? 'none' : worked.every(s => s.approved) ? 'approved' : 'waiting',
    clean_ids: checked.sheets.filter(s => s.clean && !s.approved).map(s => s.id),
  }
}
