/**
 * TEAM-1 — "who was rostered, when": the one read behind late, missed and rostered-vs-worked, the staff app and cover.
 *
 * Attendance and the clock-out variance check compared timesheets with `staff_shifts`, which has no rows: the published
 * roster lives in pos_rosters. So nobody was ever late. Server only; callers pass a business they have already checked.
 */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { toAESTEnd, toAESTStart } from '@/lib/date-au'
import type { ShiftEntry } from './roster'
import { availabilityCounts, naiveWall, removedShifts, toShift, usableShifts, type AvailabilityRow, type RemovedShift } from './roster-shape'
import { mondayOf } from './schedule-week'
import { partOf, type Window } from './time-off'

export interface RosteredShift extends ShiftEntry { week_start: string; published: boolean; source: 'roster' | 'added' }
export interface LeaveSpan { id: string; staff_id: string; start_date: string; end_date: string; leave_type: string; status: string; part?: Window | null }
export interface OpenShift { id: string; date: string; start_time: string; end_time: string; break_minutes: number; role: string | null; notes: string | null; /** Where it is; null = not said. */ outlet_id?: string | null; area_id?: string | null; /** TEAM-7 — made by Aria's build for the hours it could not cover. */ built?: boolean; /** TEAM-7 — and made since that week was last published (or it never was), so it waits with the owner's other changes: staff are not shown it or told about it. */ unseen?: boolean }

export interface TeamDays {
  shifts: RosteredShift[]
  /** Open shifts still to fill, from today's date window. */
  open: OpenShift[]
  removed: RemovedShift[]
  /** Mondays with a published roster: with none, "not rostered" says nothing about a timesheet. */
  publishedWeeks: Set<string>
}

/** Venue dates, both ends included. */
export async function loadTeamDays(businessId: string, from: string, to: string, timezone: string): Promise<TeamDays> {
  const [rosterQ, addedQ] = await Promise.all([
    supabaseAdmin.from('pos_rosters').select('week_start,outlet_id,shifts,published,status,published_at').eq('business_id', businessId).gte('week_start', mondayOf(from)).lte('week_start', to),
    allRows(supabaseAdmin.from('staff_shifts').select('id,staff_member_id,staff_name,start_time,end_time,role,status,notes,break_minutes,confirmed_by_staff,outlet_id,area_id,ai_generated,created_at')
      .eq('business_id', businessId).gte('start_time', toAESTStart(from, timezone)).lte('start_time', toAESTEnd(to, timezone)).order('id')),
  ])
  if (rosterQ.error) throw new Error('pos_rosters read failed: ' + rosterQ.error.message)
  if (addedQ.error) throw new Error('staff_shifts read failed: ' + addedQ.error.message)
  const inside = (iso: string) => iso.slice(0, 10) >= from && iso.slice(0, 10) <= to
  const out: TeamDays = { shifts: [], open: [], removed: [], publishedWeeks: new Set() }
  for (const r of (rosterQ.data ?? []) as Array<{ week_start: string; outlet_id?: string | null; shifts: unknown; published: boolean | null; status: string | null }>) {
    const published = r.published === true || r.status === 'published'
    const { shifts } = usableShifts(r.shifts, timezone)
    if (published && shifts.length) out.publishedWeeks.add(mondayOf(r.week_start))
    out.shifts.push(...shifts.filter(s => inside(s.start_time)).map(s => ({ ...s, outlet_id: r.outlet_id ?? s.outlet_id, week_start: r.week_start, published, source: 'roster' as const })))
    out.removed.push(...removedShifts(r.shifts))
  }
  // When each site's week last went out. An open shift Aria's build made after that is one of the changes still waiting.
  const went = new Map<string, number>()
  for (const r of (rosterQ.data ?? []) as Array<{ week_start: string; outlet_id?: string | null; published: boolean | null; status: string | null; published_at?: string | null }>) if ((r.published === true || r.status === 'published') && r.published_at) for (const k of [mondayOf(r.week_start) + '|' + (r.outlet_id ?? ''), mondayOf(r.week_start) + '|']) went.set(k, Math.max(went.get(k) ?? 0, Date.parse(r.published_at)))
  for (const a of (addedQ.data ?? []) as Array<Record<string, unknown>>) {
    if (!a.end_time) continue
    if (a.status === 'open' && !a.staff_member_id) {
      const start = naiveWall(String(a.start_time), timezone)
      out.open.push({ id: String(a.id), date: start.slice(0, 10), start_time: start, end_time: naiveWall(String(a.end_time), timezone), break_minutes: Number(a.break_minutes) || 0, role: (a.role as string | null) ?? null, notes: (a.notes as string | null) ?? null, outlet_id: (a.outlet_id as string | null) ?? null, area_id: (a.area_id as string | null) ?? null, ...(a.ai_generated === true ? { built: true, ...(Date.parse(String(a.created_at)) <= (went.get(mondayOf(start.slice(0, 10)) + '|' + ((a.outlet_id as string | null) ?? '')) ?? -1) ? {} : { unseen: true }) } : {}) })
      continue
    }
    const s = toShift({ ...a, hours: 0 }, 0, timezone)
    if (s && a.status !== 'cancelled' && a.status !== 'filled') out.shifts.push({ ...s, week_start: mondayOf(s.start_time.slice(0, 10)), published: true, source: 'added' })
  }
  out.shifts.sort((x, y) => x.start_time.localeCompare(y.start_time))
  out.open.sort((x, y) => x.start_time.localeCompare(y.start_time))
  return out
}

export async function loadAbsences(businessId: string, from: string, to: string): Promise<{ leave: LeaveSpan[]; unavailable: AvailabilityRow[] }> {
  const [leaveQ, availQ] = await Promise.all([
    supabaseAdmin.from('staff_leave').select('id,staff_id,start_date,end_date,leave_type,status,notes').eq('business_id', businessId).in('status', ['approved', 'pending']).lte('start_date', to).gte('end_date', from),
    supabaseAdmin.from('staff_availability').select('*').eq('business_id', businessId),
  ])
  if (leaveQ.error) throw new Error('staff_leave read failed: ' + leaveQ.error.message)
  if (availQ.error) throw new Error('staff_availability read failed: ' + availQ.error.message)
  // The old accrual job stored a credit as a one-day approved leave row; nobody is away on those days.
  return { leave: ((leaveQ.data ?? []) as Array<LeaveSpan & { notes?: string | null }>).filter(l => l.leave_type !== 'accrual' && l.notes !== 'auto-accrual').map(l => { const part = partOf(l); return part ? { ...l, part } : l }), unavailable: ((availQ.data ?? []) as AvailabilityRow[]).filter(availabilityCounts) }
}

/** The published shift a clock-in belongs to: same person, nearest start, no more than 6 hours away. */
export function shiftForClockIn<T extends Pick<ShiftEntry, 'staff_member_id' | 'start_time'>>(shifts: T[], staffId: string | null, clockInWall: string): T | null {
  const at = Date.parse(clockInWall.slice(0, 16) + ':00Z')
  let best: T | null = null, gap = 6 * 3600_000 + 1
  for (const s of shifts) {
    if (!staffId || s.staff_member_id !== staffId) continue
    const d = Math.abs(Date.parse(s.start_time.slice(0, 16) + ':00Z') - at)
    if (d < gap) { best = s; gap = d }
  }
  return best
}
