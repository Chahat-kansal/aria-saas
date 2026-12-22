import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { usableShifts } from './roster-shape'
import { venueMonday } from './schedule-week'
import { createServerSupabaseClient } from '@/lib/supabase-server'

export interface PortalIdentity {
  staff_member_id: string
  business_id: string
  first_name: string
  last_name: string
  preferred_name: string | null
  position: string
  employment_type: string
  color: string
  pay_type: string
  portal_enabled: boolean
}

export async function resolvePortalIdentity(): Promise<PortalIdentity | null> {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: sm } = await supabase.from('staff_members')
    .select('id,business_id,first_name,last_name,preferred_name,position,employment_type,color,pay_type,portal_enabled')
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle()

  if (!sm || !sm.portal_enabled) return null

  return {
    staff_member_id: String(sm.id),
    business_id: String(sm.business_id),
    first_name: String(sm.first_name),
    last_name: String(sm.last_name),
    preferred_name: sm.preferred_name ? String(sm.preferred_name) : null,
    position: String(sm.position ?? ''),
    employment_type: String(sm.employment_type ?? 'casual'),
    color: String(sm.color ?? '#6366f1'),
    pay_type: String((sm as Record<string,unknown>).pay_type ?? 'hourly'),
    portal_enabled: Boolean(sm.portal_enabled),
  }
}

export async function getOwnShifts(
  staffMemberId: string,
  businessId: string,
  weeksAhead = 4,
): Promise<Array<{
  week_start: string
  start_time: string
  end_time: string
  hours: number
  role: string | null
  area_name: string | null
  confirmed_by_staff: boolean
  shift_id: string
}>> {
  const supabase = createServerSupabaseClient()
  const timezone = await resolveBusinessTimezone(businessId)
  // ROSTER-ONE — from THIS week's Monday on the venue's clock. It was "week_start >= today (UTC)", so from
  // Tuesday a published roster disappeared from the staff portal for the rest of its own week.
  const firstWeek = venueMonday(timezone)

  const { data: rosters, error } = await supabase.from('pos_rosters')
    .select('week_start,shifts')
    .eq('business_id', businessId)
    .eq('published', true)
    .gte('week_start', firstWeek)
    .lte('week_start', addDaysYmd(firstWeek, weeksAhead * 7))
    .order('week_start')
  if (error) throw new Error('pos_rosters read failed: ' + error.message)

  return (rosters ?? []).flatMap(roster => usableShifts(roster.shifts, timezone).shifts
    .filter(s => s.staff_member_id === staffMemberId)
    .map(s => ({
      week_start: String(roster.week_start), start_time: s.start_time, end_time: s.end_time, hours: s.hours,
      role: s.role, area_name: s.area_name, confirmed_by_staff: s.confirmed_by_staff, shift_id: s.id,
    })))
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
}

export async function getOwnLeaveBalances(staffMemberId: string): Promise<Array<{
  leave_type: string; accrued_days: number; taken_days: number; remaining_days: number
}>> {
  const supabase = createServerSupabaseClient()
  const year = new Date().getFullYear()

  const { data } = await supabase.from('staff_leave_balances')
    .select('leave_type,opening_balance_days,accrued_days,taken_days,adjusted_days')
    .eq('staff_member_id', staffMemberId)
    .eq('year', year)

  return (data ?? []).map((b: Record<string, unknown>) => {
    const accrued = (Number(b.opening_balance_days) || 0) + (Number(b.accrued_days) || 0) + (Number(b.adjusted_days) || 0)
    const taken = Number(b.taken_days) || 0
    return {
      leave_type: String(b.leave_type),
      accrued_days: +accrued.toFixed(1),
      taken_days: +taken.toFixed(1),
      remaining_days: +Math.max(0, accrued - taken).toFixed(1),
    }
  })
}
