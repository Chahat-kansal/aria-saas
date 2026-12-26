/** TEAM-8 — the reads behind leave-count.ts: the published roster, repeating patterns, recent weeks, agreed hours and the state's public holidays. Server only. A failed read throws (RULE 7). */
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { isAuPublicHoliday } from '@/lib/au-public-holidays'
import { accrualPerson, type PersonRow } from './leave-accrual-load'
import { VERIFIED_AWARDS } from './award-pay'
import { countLeave, usualWeek, type LeaveCount, type LeaveFacts } from './leave-count'
import { loadAwardContext } from './roster'
import { readPattern, shiftsIn } from './roster-pattern'
import { loadTeamDays, type RosteredShift } from './rostered'
import { mondayOf, venueToday } from './schedule-week'
import type { Window } from './time-off'

export interface LeaveCounter {
  timezone: string; today: string
  facts: (staffId: string) => LeaveFacts | null
  /** null = not a person of this business. */
  count: (staffId: string, from: string, to: string, part?: Window | null) => LeaveCount | null
  /** Their published shifts in that time, for "shifts affected". */
  shifts: (staffId: string, from: string, to: string) => RosteredShift[]
}
const RECENT_WEEKS = 4
/** `from` and `to` cover every span that will be asked about. */
export async function loadLeaveCounter(businessId: string, staffIds: string[], from: string, to: string, now = new Date()): Promise<LeaveCounter> {
  const ctx = await loadAwardContext(businessId), timezone = ctx.timezone as string, today = venueToday(timezone, now), ids = [...new Set(staffIds)], a = mondayOf(from), z = addDaysYmd(mondayOf(to), 6)
  // Whole weeks already behind us, so a half-worked week does not make somebody look part-time.
  const thisWeek = mondayOf(today), seen = addDaysYmd(thisWeek, -7 * RECENT_WEEKS)
  const [span, recent, staffQ] = await Promise.all([
    loadTeamDays(businessId, a, z, timezone), loadTeamDays(businessId, seen, addDaysYmd(thisWeek, -1), timezone),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,position,employment_type,custom_fields').eq('business_id', businessId).in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const people = new Map(((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string; position: string | null; employment_type: string | null; custom_fields: unknown }>).map(p => [p.id, p])), memo = new Map<string, LeaveFacts>()
  // The pay engine's rule, not a second one. When more than one award may cover the shop, only if they all say it.
  const pastAgreed = ctx.awards.length > 0 && ctx.awards.every(a => VERIFIED_AWARDS[a].weekly_clause?.part_time_over_agreed === true)
  const own = (list: RosteredShift[], id: string) => list.filter(s => s.published && s.staff_member_id === id)
  const facts = (id: string): LeaveFacts | null => {
    const p = people.get(id); if (!p) return null
    if (!memo.has(id)) {
      const pattern = readPattern(p.custom_fields), who = { id, name: `${p.first_name} ${p.last_name}`.trim(), color: null, position: p.position }
      memo.set(id, { person: accrualPerson(p as unknown as PersonRow), roster: own(span.shifts, id), pattern: pattern ? m => shiftsIn(pattern, m, who, randomUUID) : null, usual: usualWeek(own(recent.shifts, id)), holiday: d => isAuPublicHoliday(d, ctx.state), past_agreed_is_overtime: pastAgreed })
    }
    return memo.get(id)!
  }
  return {
    timezone, today, facts,
    count: (id, f, t, part = null) => { const x = facts(id); return x ? countLeave(x, f, t, part) : null },
    shifts: (id, f, t) => own(span.shifts, id).filter(s => s.start_time.slice(0, 10) >= f && s.start_time.slice(0, 10) <= t),
  }
}
