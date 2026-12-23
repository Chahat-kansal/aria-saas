/**
 * TEAM-3 — cover for someone who is away more than a day. Each shift they still have in those dates, with everyone who is free for
 * it, best first (the same order as cover for one shift). It suggests a different spread only by what is true now: nobody is put on
 * here, and the owner is never asked why the person is away. Server only.
 */
import { whoCanCover, type Candidate } from './cover'
import { shiftInstant } from './roster-shape'
import { loadPicture } from './shift-requests-store'

export interface PlanShift { id: string; start: string; end: string; role: string | null; published: boolean; was_cents: number | null; free: Array<Pick<Candidate, 'id' | 'name' | 'cost_cents' | 'hours_week' | 'has_skill' | 'over_38'>>; pick: string | null }
export interface CoverPlan { shifts: PlanShift[]; more: number; beyond: boolean }
const MOST = 14

export async function coverPlan(businessId: string, staffId: string, from: string, to: string, now = new Date()): Promise<CoverPlan> {
  const pic = await loadPicture(businessId, undefined, undefined, now)
  const theirs = pic.days.shifts.filter(s => s.source === 'roster' && s.staff_member_id === staffId && s.start_time.slice(0, 10) >= from && s.start_time.slice(0, 10) <= to && shiftInstant(s.start_time, pic.timezone).getTime() > now.getTime())
  const shifts: PlanShift[] = [], given = new Map<string, Array<{ start: string; end: string }>>(), ms = (n: string) => Date.parse(n.slice(0, 16) + ':00Z'), rest = (pic.rest_hours ?? 10) * 3600_000
  for (const s of theirs.slice(0, MOST)) {
    const c = await whoCanCover(businessId, s.id)
    if (!c) continue
    const free = c.people.filter(p => !p.busy)
    // Someone already picked for a shift above is not picked again too close to it. They can still be chosen by hand.
    const pick = free.find(p => p.has_skill !== false && !p.over_38 && (given.get(p.id) ?? []).every(g => ms(s.start_time) - ms(g.end) >= rest)) ?? null
    if (pick) given.set(pick.id, [...(given.get(pick.id) ?? []), { start: s.start_time, end: s.end_time }])
    shifts.push({ id: s.id, start: s.start_time, end: s.end_time, role: s.role, published: s.published, was_cents: c.gap.from?.cost_cents ?? null, pick: pick?.id ?? null, free: free.map(({ id, name, cost_cents, hours_week, has_skill, over_38 }) => ({ id, name, cost_cents, hours_week, has_skill, over_38 })) })
  }
  return { shifts, more: Math.max(0, theirs.length - MOST), beyond: to > pic.today && (Date.parse(to) - Date.parse(pic.today)) / 86_400_000 > 28 }
}
