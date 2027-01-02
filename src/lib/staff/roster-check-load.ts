/**
 * TEAM-3 — the reads behind checkRoster(), once, for the pre-publish check and for publishing itself, so what the owner is shown
 * and what an owner-chosen stop refuses are the same list. Server only; the caller has checked the business and the site.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { isAuPublicHoliday } from '@/lib/au-public-holidays'
import { loadCoverHours } from './cover-rules'
import { loadAwardContext, shiftWallClock } from './roster'
import { checkRoster, type Breach, type CheckShift } from './roster-check'
import { toDraftShifts } from './roster-price-load'
import { readWeek } from './roster-store'
import { mondayOf, venueToday } from './schedule-week'
import { shiftsElsewhere } from './sites'
import { currentDocs, loadStaffDocs } from './staff-docs'
import { mustDo } from './must-do'
import { loadTeamRules, type TeamRules } from './team-rules'
import { partOf } from './time-off'
import { keepsOff } from './work-papers'

export async function checkWeek(bid: string, weekStart: string, shifts: unknown[], site: string | null) {
  const week = mondayOf(weekStart), ctx = await loadAwardContext(bid), tz = ctx.timezone as string, today = venueToday(tz)
  const off = new Set((shifts as Array<{ id?: unknown; absent?: unknown }>).filter(s => s?.absent).map(s => String(s.id))), draft = toDraftShifts(shifts).filter(s => !off.has(s.id)), extra = new Map((shifts as Array<Record<string, unknown>>).map(s => [String(s?.id ?? ''), { told: (s?.told as string | null | undefined) ?? null, break_at: (s?.break_at as string | null | undefined) ?? null }]))
  const [untrained, staffQ, docs, leaveQ, stored, before, after] = await Promise.all([
    mustDo(bid),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,employment_type,date_of_birth,position,staff_member_skills(staff_skills(name))').eq('business_id', bid).in('id', [...new Set(draft.map(s => s.staff_member_id)), '00000000-0000-0000-0000-000000000000']),
    loadStaffDocs(bid),
    supabaseAdmin.from('staff_leave').select('staff_id,start_date,end_date,notes').eq('business_id', bid).eq('status', 'approved').lte('start_date', addDaysYmd(week, 6)).gte('end_date', week),
    readWeek(supabaseAdmin, bid, week, tz, site), readWeek(supabaseAdmin, bid, addDaysYmd(week, -7), tz, site), readWeek(supabaseAdmin, bid, addDaysYmd(week, 7), tz, site),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  if (leaveQ.error) throw new Error('staff_leave read failed: ' + leaveQ.error.message)
  // TEAM-3 — a person is one person at every site: their hours, rest and double bookings are checked across all of them.
  const siteId = site ?? stored.outletId, [elsewhere, rules] = await Promise.all([shiftsElsewhere(bid, week, tz, siteId), siteId ? loadCoverHours(bid, siteId) : Promise.resolve([])])
  // Only the newest certificate of each kind: an old one beside its renewal is not a lapse.
  const lapsed = currentDocs(docs).filter(d => d.expiry && d.expiry < addDaysYmd(week, 7))
  const staff = (staffQ.data ?? []) as unknown as Array<{ id: string; first_name: string; last_name: string | null; employment_type: string | null; date_of_birth: string | null; position: string | null; staff_member_skills: Array<{ staff_skills: { name: string } | null }> | null }>
  const skills = new Map(staff.map(p => [p.id, [p.position, ...(p.staff_member_skills ?? []).map(k => k.staff_skills?.name)].map(x => (x ?? '').trim().toLowerCase()).filter(Boolean)]))
  const asCheck = (s: { id: string; staff_member_id: string; start_time: string; end_time: string; break_minutes: number }, t?: { told: string | null; break_at: string | null }): CheckShift => ({ id: s.id, staff_member_id: s.staff_member_id, start_time: shiftWallClock(s.start_time, ctx), end_time: shiftWallClock(s.end_time, ctx), break_minutes: Number(s.break_minutes) || 0, told: t?.told, break_at: t?.break_at })
  const published = !!stored.row && (stored.row.published === true || stored.row.status === 'published')
  const breaches = checkRoster({
    weekStart: week, today, awards: ctx.awards, published,
    people: staff.map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name ?? ''}`.trim(), employment_type: p.employment_type, date_of_birth: p.date_of_birth, lapsed: lapsed.filter(d => d.staff_id === p.id).map(d => ({ name: d.name, expiry: d.expiry!, blocks: keepsOff(d) })), unfinished: untrained.get(p.id) })),
    shifts: draft.map(s => asCheck(s, extra.get(s.id))), near: [...before.shifts, ...after.shifts].filter(s => !s.absent).map(s => asCheck(s)), elsewhere,
    leave: ((leaveQ.data ?? []) as Array<{ staff_id: string; start_date: string; end_date: string; notes: string | null }>).map(l => ({ ...l, part: partOf(l) })),
    cover: { rules, can: (id, role) => !!skills.get(id)?.includes(role.trim().toLowerCase()), skip: Array.from({ length: 7 }, (_, i) => addDaysYmd(week, i)).filter(d => isAuPublicHoliday(d, ctx.state) === true) },
  })
  return { week, ctx, today, draft, published, siteId, breaches }
}

/** The breaches an owner has said must never go out. Empty when no stop is switched on. */
export const stopped = (breaches: Breach[], r: Pick<TeamRules, 'block_lapsed' | 'block_rest' | 'block_over_38' | 'block_training'>): Breach[] => breaches.filter(b => (b.kind === 'certificate' && b.level === 'breach' && r.block_lapsed) || (b.kind === 'training' && r.block_training) || (b.kind === 'rest' && r.block_rest) || (b.kind === 'week_hours' && r.block_over_38))

/** MB12 — what a roster Aria puts forward would break, in words, for the card or the answer it is put forward in. A check that could not run is said. */
export async function proposalChecks(bid: string, weekStart: string, shifts: unknown[], site: string | null): Promise<{ found: string[]; line: string }> {
  try {
    const found = (await checkWeek(bid, weekStart, shifts, site)).breaches.filter(b => b.kind !== 'not_checked').map(b => b.text)
    return { found, line: found.length ? `Checked against your award: ${found.length} ${found.length === 1 ? 'thing' : 'things'} to look at. ${found.join(' ')}` : 'Checked against your award: nothing found. It does not check under-18 hours, split shifts or anything you have agreed in writing.' }
  } catch (e) { console.error('[roster-check] a proposal was not checked:', (e as Error).message); return { found: [], line: 'This could not be checked against your award just now. Check it on the Roster page before you publish.' } }
}
/** The owner's own stops ("never publish a short night"), for a stored week that is about to go out from a card instead of the Roster page. */
export async function storedWeekStops(bid: string, weekStart: string, site: string | null, timezone: string): Promise<string[]> {
  const rules = await loadTeamRules(bid)
  if (!(rules.block_lapsed || rules.block_rest || rules.block_over_38 || rules.block_training)) return []
  return stopped((await checkWeek(bid, weekStart, (await readWeek(supabaseAdmin, bid, mondayOf(weekStart), timezone, site)).shifts, site)).breaches, rules).map(b => b.text)
}
