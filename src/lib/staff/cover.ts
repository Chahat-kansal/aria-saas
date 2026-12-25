/**
 * TEAM-1 — FILL THE GAP. For one shift: everyone on the team, who is free, what each would cost for exactly that shift
 * under the award (weekend, evening and holiday rates), whether they have the skill, and their hours so far that week.
 * The owner picks; nobody is rostered or messaged by this file. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { hydrateShiftCosts, type ShiftEntry } from './roster'
import { accrualPerson, type PersonRow } from './leave-accrual-load'
import { weekHoursOf } from './leave-accrual'
import { isOver, readWants, settled, type Wants } from './hours-wanted'
import { shiftInstant } from './roster-shape'
import { mondayOf } from './schedule-week'
import { loadPicture, type TeamPicture } from './shift-requests-store'
import { whyNotFree, type FreeCheck } from './who-is-free'
import type { WeekShift } from './week-hours'

export interface Candidate { id: string; name: string; first: string; mobile: string | null; busy: string | null; cost_cents: number | null; hours_week: number; has_skill: boolean | null; over_38: boolean; /** TEAM-7 — agreed hours a week. null = not recorded (or casual). */ agreed?: number | null; /** Has said they are happy to be called for a last-minute shift. */ on_call?: boolean; /** TEAM-2 — the hours a week they want, and whether this shift would take them past it. */ wants?: Wants | null; past_wants?: boolean }
export interface Gap { id: string; kind: 'shift' | 'open'; week_start: string; start: string; end: string; break_minutes: number; role: string | null; /** TEAM-3 — the site it is at. */ outlet_id?: string | null; from: { id: string; name: string; reason: string | null; cost_cents: number | null } | null }

export function findGap(pic: TeamPicture, id: string): Gap | null {
  const s = pic.days.shifts.find(x => x.id === id && x.source === 'roster')
  if (s) return { id, kind: 'shift', week_start: s.week_start, start: s.start_time, end: s.end_time, break_minutes: s.break_minutes, role: s.role, outlet_id: s.outlet_id, from: { id: s.staff_member_id, name: s.staff_name, reason: s.decline_reason ?? null, cost_cents: s.cost_cents > 0 ? s.cost_cents : null } }
  const o = pic.days.open.find(x => x.id === id)
  return o ? { id, kind: 'open', week_start: mondayOf(o.date), start: o.start_time, end: o.end_time, break_minutes: o.break_minutes, role: o.role, outlet_id: o.outlet_id, from: null } : null
}

/** What this shift costs with this person on it. null = no pay rate on file. */
export async function costFor(businessId: string, g: Pick<Gap, 'id' | 'start' | 'end' | 'break_minutes' | 'role'>, staffIds: string[], /** What everyone is on that week: someone near 38 hours costs overtime for it. */ week?: WeekShift[]): Promise<Map<string, number | null>> {
  const priced = await hydrateShiftCosts(staffIds.map(id => ({
    id: g.id, staff_member_id: id, staff_name: '', staff_color: '', outlet_id: null, area_id: null, area_name: null, role: g.role, start_time: g.start, end_time: g.end,
    break_minutes: g.break_minutes, hours: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' as const,
  })), businessId, supabaseAdmin, week)
  return new Map(priced.map((s: ShiftEntry) => [s.staff_member_id, s.pay_flags?.includes('rate_unknown') || s.cost_cents <= 0 ? null : s.cost_cents]))
}

/** TEAM-2 — what each of several shifts would pay ONE person, before tax, by shift id. null = no pay rate on file. */
export async function payFor(businessId: string, staffId: string, shifts: Array<{ id: string; start: string; end: string; break_minutes: number; role: string | null }>): Promise<Map<string, number | null>> {
  const priced = await hydrateShiftCosts(shifts.map(s => ({
    id: s.id, staff_member_id: staffId, staff_name: '', staff_color: '', outlet_id: null, area_id: null, area_name: null, role: s.role, start_time: s.start, end_time: s.end,
    break_minutes: s.break_minutes, hours: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' as const,
  })), businessId, supabaseAdmin)
  return new Map(priced.map(s => [s.id, s.pay_flags?.includes('rate_unknown') || s.cost_cents <= 0 ? null : s.cost_cents]))
}

/** Agreed hours a week from their file: 38 for full-time unless the owner said otherwise. null for a casual, and when it was never recorded. */
export const agreedHours = (p: unknown): number | null => { const x = p as PersonRow; return x.employment_type === 'casual' ? null : weekHoursOf(accrualPerson(x)) }

export function rankCandidates(list: Candidate[]): Candidate[] {
  const score = (c: Candidate) => [c.busy ? 1 : 0, c.has_skill === false ? 1 : 0, c.over_38 ? 1 : 0, c.past_wants ? 1 : 0]
  return [...list].sort((a, b) => {
    const x = score(a), y = score(b)
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]
    if ((a.cost_cents === null) !== (b.cost_cents === null)) return a.cost_cents === null ? 1 : -1
    return (a.cost_cents ?? 0) - (b.cost_cents ?? 0) || a.hours_week - b.hours_week || a.name.localeCompare(b.name)
  })
}

export async function whoCanCover(businessId: string, id: string): Promise<{ gap: Gap; people: Candidate[]; started: boolean } | null> {
  const wide = await loadPicture(businessId), g = findGap(wide, id)
  if (!g) return null
  // TEAM-7 — once a shift has begun the app no longer lets anyone ask for it, so the owner is told to ring instead.
  return { ...(await candidatesFor(businessId, g, await loadPicture(businessId, g.week_start, addDaysYmd(g.week_start, 6)))), started: shiftInstant(g.start, wide.timezone).getTime() <= Date.now() }
}
/** TEAM-2 — the same list for any stretch of time against any picture of the week, so a roster still being edited on screen gets the same answer as a saved one. */
export async function candidatesFor(businessId: string, g: Gap, pic: Pick<TeamPicture, 'days'> & FreeCheck): Promise<{ gap: Gap; people: Candidate[] }> {
  const end = addDaysYmd(g.week_start, 6)
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,mobile,employment_type,custom_fields,staff_member_skills(staff_skills(name))').eq('business_id', businessId).eq('status', 'active').order('first_name').limit(100)
  if (error) throw new Error('staff_members read failed: ' + error.message)
  const team = ((data ?? []) as unknown as Array<Record<string, unknown>>).filter(m => m.id !== g.from?.id)
  // The person who was on is priced the same way as everyone else, so "costs more" compares like with like.
  const cost = await costFor(businessId, g, [...team.map(m => String(m.id)), ...(g.from ? [g.from.id] : [])], pic.days.shifts)
  if (g.from) g.from.cost_cents = cost.get(g.from.id) ?? null
  const long = (Date.parse(g.end.slice(0, 16) + 'Z') - Date.parse(g.start.slice(0, 16) + 'Z')) / 3600_000 - g.break_minutes / 60
  const want = (g.role ?? '').trim().toLowerCase()
  return {
    gap: g,
    people: rankCandidates(team.map(m => {
      const sid = String(m.id), hours = +pic.days.shifts.filter(s => !s.absent && s.staff_member_id === sid && s.start_time.slice(0, 10) >= g.week_start && s.start_time.slice(0, 10) <= end).reduce((t, s) => t + s.hours, 0).toFixed(1)
      const skills = ((m.staff_member_skills as Array<{ staff_skills: { name: string } | null }> | null) ?? []).map(k => k.staff_skills?.name?.trim().toLowerCase()).filter(Boolean)
      const wants = settled(readWants(m.custom_fields))
      return {
        agreed: agreedHours(m), wants, past_wants: isOver(hours + long, wants),
        id: sid, name: `${m.first_name} ${m.last_name}`.trim(), first: String(m.preferred_name || m.first_name), mobile: (m.mobile as string | null) ?? null, busy: whyNotFree(sid, g.start, g.end, pic, [], g.break_minutes),
        cost_cents: cost.get(sid) ?? null, hours_week: hours, has_skill: want && skills.length ? skills.includes(want) : null, over_38: hours + long > 38, on_call: (m.custom_fields as { on_call?: { on?: boolean } } | null)?.on_call?.on === true,
      }
    })),
  }
}
