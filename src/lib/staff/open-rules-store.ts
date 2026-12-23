/** TEAM-2 — the reads behind open-rules.ts, the owner's list of who wants a shift, and "first who fits". Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { costFor, findGap } from './cover'
import { blockers, cautions, NO_RULE, type OpenRule, type Standing } from './open-rules'
import { mondayOf } from './schedule-week'
import { loadPicture, loadRequests, type TeamPicture } from './shift-requests-store'
import { stageOf } from './shift-requests'
import { loadStaffDocs } from './staff-docs'
import { readTeamSettings } from './team-settings'
import { whyNotFree } from './who-is-free'

export const onCall = (custom: unknown) => (custom as { on_call?: { on?: boolean } } | null)?.on_call?.on === true
const paid = (s: { start: string; end: string; break_minutes?: number }) => Math.max(0, (Date.parse(s.end.slice(0, 16) + 'Z') - Date.parse(s.start.slice(0, 16) + 'Z')) / 3600_000 - (s.break_minutes ?? 0) / 60)

/** Everyone's standing. `week` (any day in it) gives hours rostered that week; without it hours are 0 and only blockers mean anything. */
export async function loadStandings(businessId: string, week: string | null = null): Promise<Map<string, Standing & { name: string; first: string }>> {
  const monday = week ? mondayOf(week) : null
  const [staffQ, docs, pic] = await Promise.all([
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,date_of_birth,custom_fields,staff_member_skills(skill_id)').eq('business_id', businessId).eq('status', 'active'),
    loadStaffDocs(businessId), monday ? loadPicture(businessId, monday, addDaysYmd(monday, 6)) : Promise.resolve(null),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  return new Map(((staffQ.data ?? []) as unknown as Array<{ id: string; first_name: string; last_name: string | null; preferred_name: string | null; date_of_birth: string | null; custom_fields: unknown; staff_member_skills: Array<{ skill_id: string }> | null }>).map(p => [p.id, {
    name: `${p.first_name} ${p.last_name ?? ''}`.trim(), first: p.preferred_name || p.first_name, born: p.date_of_birth, on_call: onCall(p.custom_fields), skills: (p.staff_member_skills ?? []).map(k => k.skill_id),
    docs: docs.filter(d => d.staff_id === p.id && d.source === 'brought').map(d => ({ type: d.type, expiry: d.expiry, checked: d.checked })),
    hours_week: +(pic?.days.shifts.filter(s => s.staff_member_id === p.id && s.start_time.slice(0, 10) >= monday! && s.start_time.slice(0, 10) <= addDaysYmd(monday!, 6)).reduce((t, s) => t + s.hours, 0) ?? 0).toFixed(1),
  }]))
}

/** Why this person can't ask for this open shift, beyond not being free. null = they can. */
export function whyNotQualified(rules: Record<string, OpenRule>, who: Standing | undefined, shift: { id: string; start_time: string }): string | null {
  const r = rules[shift.id]
  return r && who ? blockers(r, who, shift.start_time.slice(0, 10))[0] ?? null : null
}

export interface Bid { request_id: string; staff_id: string; name: string; asked_at: string; message: string | null; cost_cents: number | null; hours_week: number; cautions: string[]; busy: string | null; on_call: boolean }
export interface BidList { shift: { id: string; start: string; end: string; role: string | null }; rule: OpenRule; bids: Bid[]; cheapest_cents: number | null }
/** Who has asked for one open shift: nothing in the way first, then what it costs, then who asked first. */
export async function bidsFor(businessId: string, shiftId: string): Promise<BidList | null> {
  const pic = await loadPicture(businessId), g = findGap(pic, shiftId)
  if (!g || g.kind !== 'open') return null
  const [settings, standing, requests] = await Promise.all([readTeamSettings(businessId), loadStandings(businessId, g.start.slice(0, 10)), loadRequests(businessId, pic.today)])
  const rule = settings.open_rules[shiftId] ?? NO_RULE, asked = requests.filter(r => stageOf(r) === 'owner' && r.detail.kind === 'claim' && r.detail.shift.shift_id === shiftId && standing.has(String(r.requester_id)))
  const cost = await costFor(businessId, g, asked.map(r => String(r.requester_id))), day = g.start.slice(0, 10), hours = paid(g)
  const bids = asked.map((r): Bid => { const id = String(r.requester_id), p = standing.get(id)!, c = cost.get(id) ?? null; return { request_id: r.id, staff_id: id, name: p.name, asked_at: r.created_at, message: r.detail.message, cost_cents: c, hours_week: p.hours_week, cautions: [...blockers(rule, p, day), ...cautions(rule, p, { day, hours }, c)], busy: whyNotFree(id, g.start, g.end, pic), on_call: p.on_call } })
    .sort((a, b) => Number(!!a.busy) - Number(!!b.busy) || Number(a.cautions.length > 0) - Number(b.cautions.length > 0) || (a.cost_cents ?? Infinity) - (b.cost_cents ?? Infinity) || a.asked_at.localeCompare(b.asked_at))
  const known = bids.map(b => b.cost_cents).filter((c): c is number => c !== null)
  return { shift: { id: shiftId, start: g.start, end: g.end, role: g.role }, rule, bids, cheapest_cents: known.length ? Math.min(...known) : null }
}

/** Can the first person who asks simply have it? null = yes. Otherwise what a person has to look at. */
export async function whyOwnerDecides(businessId: string, staffId: string, shift: { shift_id: string; start: string; end: string; break_minutes?: number; role: string | null }): Promise<string[] | null> {
  const rule = (await readTeamSettings(businessId)).open_rules[shift.shift_id]
  if (!rule?.auto) return ['your manager picks who gets this one']
  const p = (await loadStandings(businessId, shift.start.slice(0, 10))).get(staffId)
  if (!p) return ['your record was not found']
  const cost = (await costFor(businessId, { id: shift.shift_id, start: shift.start, end: shift.end, break_minutes: shift.break_minutes ?? 0, role: shift.role }, [staffId])).get(staffId) ?? null
  const all = [...blockers(rule, p, shift.start.slice(0, 10)), ...cautions(rule, p, { day: shift.start.slice(0, 10), hours: paid(shift) }, cost)]
  return all.length ? all : null
}
export type { TeamPicture }
