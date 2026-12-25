import { signedOut } from './app-access'
import { partTimes } from './shift-parts'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { jobsOn, type JobList } from './job-lists'
import type { ShiftTask } from './roster'
import { readTeamSettings } from './team-settings'
import { loadTeamDays, type TeamDays } from './rostered'
import { venueMonday } from './schedule-week'
import { loadSites } from './sites'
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
  /** TEAM-2 — the login behind this person, for their own devices (push). */
  user_id: string
}

export async function resolvePortalIdentity(): Promise<PortalIdentity | null> {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: sm } = await supabase.from('staff_members')
    .select('id,business_id,first_name,last_name,preferred_name,position,employment_type,color,pay_type,portal_enabled,custom_fields')
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle()

  if (!sm || !sm.portal_enabled) return null
  // TEAM-8 S3 — a login from before they were signed out everywhere (a lost phone) is not them.
  if (await signedOut((sm as { custom_fields?: unknown }).custom_fields, () => supabase)) return null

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
    user_id: user.id,
  }
}

const hhmm = (m: number) => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
export interface OwnShift {
  week_start: string
  start_time: string
  end_time: string
  hours: number
  role: string | null
  area_name: string | null
  /** TEAM-3 — which site, only when the business has more than one. */
  site_name?: string | null
  confirmed_by_staff: boolean
  shift_id: string
  notes: string | null
  break_minutes: number
  /** When the break is planned to start, 'HH:MM'. null = no time planned. */
  break_at?: string | null
  declined_at: string | null
  decline_reason: string | null
  /** TEAM-5 — the manager marked them off this one. Absent = no. */
  marked_off?: boolean
  /** TEAM-5 — the shift in parts, with the area of each. Absent = one stretch. */
  parts?: Array<{ kind: 'work' | 'break'; from: string; to: string; area: string | null }>
  moved_from: { start: string; end: string; at: string } | null
  tasks: ShiftTask[]
  /** TEAM-5 — Aria drafted this shift; 'auto' = and published the week without a person. Absent = a person put it there. */
  by_aria?: 'checked' | 'auto'
  /** false = added by hand outside the roster: shown, but it has no roster to answer on. */
  can_answer: boolean
}

/** One person's published shifts from this Monday. Read by the server for them: only their own rows leave it (no one else's shifts or wage costs). */
export async function getOwnShifts(staffMemberId: string, businessId: string, weeksAhead = 4): Promise<OwnShift[]> {
  const timezone = await resolveBusinessTimezone(businessId)
  // ROSTER-ONE — from THIS week's Monday on the venue's clock. It was "week_start >= today (UTC)", so from
  // Tuesday a published roster disappeared from the staff portal for the rest of its own week.
  const firstWeek = venueMonday(timezone)
  const [team, settings, sites] = await Promise.all([loadTeamDays(businessId, firstWeek, addDaysYmd(firstWeek, weeksAhead * 7), timezone), readTeamSettings(businessId), siteNames(businessId)])
  return ownShifts(team, staffMemberId, settings.job_lists, sites)
}

/** Site names by id; empty with one site, or when they cannot be read (the shift still shows). */
export async function siteNames(businessId: string): Promise<Record<string, string>> {
  try { const s = await loadSites(businessId); return s.length > 1 ? Object.fromEntries(s.map(x => [x.id, x.name])) : {} } catch (e) { console.error('[portal] site names not read:', e instanceof Error ? e.message : String(e)); return {} }
}

export function ownShifts(team: Pick<TeamDays, 'shifts'>, staffMemberId: string, lists: JobList[] = [], sites: Record<string, string> = {}): OwnShift[] {
  const sameDay = (at: string) => team.shifts.filter(s => s.published && s.source === 'roster' && s.start_time.slice(0, 10) === at.slice(0, 10))
  return team.shifts.filter(s => s.published && s.staff_member_id === staffMemberId).map(s => ({
    week_start: s.week_start, start_time: s.start_time, end_time: s.end_time, hours: s.hours, role: s.role, area_name: s.area_name, ...(s.outlet_id && sites[s.outlet_id] ? { site_name: sites[s.outlet_id] } : {}),
    confirmed_by_staff: s.confirmed_by_staff, shift_id: s.id, notes: s.notes, break_minutes: s.break_minutes, break_at: s.break_at ?? null, declined_at: s.declined_at ?? null,
    decline_reason: s.decline_reason ?? null, moved_from: s.moved_from ?? null, tasks: s.source === 'roster' ? jobsOn(s, sameDay(s.start_time), lists) : s.tasks ?? [], can_answer: s.source === 'roster', ...(s.ai_generated ? { by_aria: s.auto_published ? 'auto' as const : 'checked' as const } : {}),
    ...(s.absent ? { marked_off: true } : {}),
    ...(s.parts ? { parts: partTimes(s).map(p => ({ kind: p.kind, from: hhmm(p.from), to: hhmm(p.to), area: p.area_name ?? null })) } : {}),
  }))
}
