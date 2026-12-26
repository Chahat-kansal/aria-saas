/**
 * TEAM-8 — who may take a colleague's shift. Being free was the only thing asked, so a cashier could be asked to cook. Now they must also do that job,
 * hold what the shift asks for, and stay inside the week's 38 hours and the day's ordinary hours. The owner is not bound by this: they can still put
 * anyone on from the roster. One answer for the list, for asking, for saying yes and for who sees an offer made to everyone. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { effectiveRules } from './award-rules'
import { hasJob } from './has-job'
import { blockers, type OpenRule } from './open-rules'
import { loadStandings } from './open-rules-store'
import { loadAwardContext } from './roster'
import { mondayOf } from './schedule-week'
import type { ShiftRef } from './shift-requests'
import { loadPicture, type TeamPicture } from './shift-requests-store'
import { currentDocs, loadStaffDocs } from './staff-docs'
import { readTeamSettings } from './team-settings'
import { whyNotFree } from './who-is-free'
import { keepsOff } from './work-papers'

export interface SwapPerson { id: string; first: string; last: string; position: string | null; skills: string[] }
export interface SwapFit {
  people: SwapPerson[]; pic: TeamPicture
  /** Why this person may not take this shift, in words a colleague may read. null = they may. `giving` = shifts leaving them in the same move. */
  why: (staffId: string, s: Pick<ShiftRef, 'shift_id' | 'start' | 'end' | 'role' | 'break_minutes'>, giving?: string[]) => string | null
}
const paid = (a: string, b: string, brk = 0) => Math.max(0, (Date.parse(b.slice(0, 16) + 'Z') - Date.parse(a.slice(0, 16) + 'Z')) / 3600_000 - brk / 60)

/** For shifts in one week. The whole week is read, whatever day it is, because hours are counted Monday to Sunday. */
export async function loadSwapFit(businessId: string, week: string): Promise<SwapFit> {
  const monday = mondayOf(week.slice(0, 10))   // a day or a shift's start time
  const [pic, docs, ctx, settings, standing, staffQ] = await Promise.all([
    loadPicture(businessId, monday, addDaysYmd(monday, 6)), loadStaffDocs(businessId), loadAwardContext(businessId), readTeamSettings(businessId), loadStandings(businessId),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,position,staff_member_skills(staff_skills(name))').eq('business_id', businessId).eq('status', 'active').order('first_name'),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const people = ((staffQ.data ?? []) as unknown as Array<{ id: string; first_name: string; last_name: string | null; preferred_name: string | null; position: string | null; staff_member_skills: Array<{ staff_skills: { name: string } | null }> | null }>).map((p): SwapPerson => ({ id: p.id, first: p.preferred_name || p.first_name, last: p.last_name ?? '', position: p.position, skills: (p.staff_member_skills ?? []).flatMap(k => (k.staff_skills?.name ? [k.staff_skills.name] : [])) }))
  // A certificate that has run out keeps somebody off a colleague's shift whether or not the owner has switched on the stop for publishing.
  const lapsed = new Map(pic.lapsed ?? [])
  for (const d of currentDocs(docs)) if (d.expiry && keepsOff(d) && d.expiry < (lapsed.get(d.staff_id) ?? '9999')) lapsed.set(d.staff_id, d.expiry)
  const free = { ...pic, lapsed, max_week_hours: 38 }, longest = effectiveRules(ctx.awards).max_ordinary_day.ft_pt, by = new Map(people.map(p => [p.id, p]))
  const why: SwapFit['why'] = (staffId, s, giving = []) => {
    const p = by.get(staffId); if (!p) return 'not on the team now'
    const busy = whyNotFree(staffId, s.start, s.end, free, giving, s.break_minutes ?? 0); if (busy) return busy
    if (!hasJob(s.role, p)) return `not down for ${s.role}`
    const rule = settings.open_rules[s.shift_id] as OpenRule | undefined, held = standing.get(staffId)
    // Colleagues may read this, so it does not say what is missing.
    if (rule && held && blockers(rule, held, s.start.slice(0, 10)).length) return "isn't cleared for that shift"
    if (longest) { const day = pic.days.shifts.filter(x => x.staff_member_id === staffId && !x.absent && !giving.includes(x.id) && x.start_time.slice(0, 10) === s.start.slice(0, 10)).reduce((t, x) => t + x.hours, 0); if (day > 0 && day + paid(s.start, s.end, s.break_minutes) > longest + 1e-9) return `would work more than ${longest} hours that day` }
    return null
  }
  return { people, pic, why }
}
