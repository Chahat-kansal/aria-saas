/**
 * TEAM-3 — more than one site. Who works where, which site a worked shift belongs to, and each site's week: rostered, worked,
 * budget and sales. A business with one site sees none of this. Server only.
 *
 * Which site a worked shift counts to, first one that is known: the site on the clock record; the site whose published roster
 * it matches; the person's usual site. Otherwise it is "no site on record" and is shown as such, never shared out.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { REVENUE_PAGE_SIZE } from '@/lib/aria/revenue-snapshot'
import { usableShifts } from './roster-shape'
import { shiftForClockIn, type RosteredShift } from './rostered'
import { mondayOf, venueDayWindow } from './schedule-week'
import { readHr } from './person-hr'
import { loadCheckedDays } from './timesheet-check-load'
import { loadTeamRules } from './team-rules'

export interface Site { id: string; name: string; is_default: boolean }
export async function loadSites(bid: string): Promise<Site[]> {
  const { data, error } = await supabaseAdmin.from('pos_outlets').select('id,name,is_default').eq('business_id', bid).eq('is_active', true).order('name')
  if (error) throw new Error('pos_outlets read failed: ' + error.message)
  return ((data ?? []) as Array<{ id: string; name: string; is_default: boolean | null }>).map(o => ({ id: o.id, name: o.name, is_default: o.is_default === true })).sort((a, b) => Number(b.is_default) - Number(a.is_default))
}
/** The site asked for, if it is one of this business's. undefined = a site that is not theirs. */
export async function checkSite(bid: string, id: string | null | undefined): Promise<string | null | undefined> {
  if (!id) return null
  return (await loadSites(bid)).some(s => s.id === id) ? id : undefined
}

export interface ElseShift { id: string; staff_member_id: string; start_time: string; end_time: string; break_minutes: number; site: string; published: boolean }
/** Everyone's shifts at the OTHER sites, a week either side, drafts included and marked. */
export async function shiftsElsewhere(bid: string, week: string, tz: string, here: string | null): Promise<ElseShift[]> {
  const sites = await loadSites(bid)
  if (sites.length < 2 || !here) return []
  const { data, error } = await supabaseAdmin.from('pos_rosters').select('outlet_id,shifts,published,status').eq('business_id', bid).gte('week_start', addDaysYmd(week, -7)).lte('week_start', addDaysYmd(week, 7)).neq('outlet_id', here)
  if (error) throw new Error('pos_rosters read failed: ' + error.message)
  return ((data ?? []) as Array<{ outlet_id: string; shifts: unknown; published: boolean | null; status: string | null }>).flatMap(r => {
    const site = sites.find(s => s.id === r.outlet_id)
    return site ? usableShifts(r.shifts, tz).shifts.map(s => ({ id: s.id, staff_member_id: s.staff_member_id, start_time: s.start_time, end_time: s.end_time, break_minutes: Number(s.break_minutes) || 0, site: site.name, published: r.published === true || r.status === 'published' })) : []
  })
}

export type SiteHow = 'clock' | 'roster' | 'usual' | 'only'
export function siteFor(sheet: { outlet_id: string | null; staff_member_id: string | null; wall: string }, published: Array<Pick<RosteredShift, 'staff_member_id' | 'start_time' | 'outlet_id'>>, home: string | null, sites: Site[]): { id: string; how: SiteHow } | null {
  const real = (id: string | null | undefined) => (id && sites.some(s => s.id === id) ? id : null)
  if (real(sheet.outlet_id)) return { id: sheet.outlet_id!, how: 'clock' }
  const rostered = real(shiftForClockIn(published, sheet.staff_member_id, sheet.wall)?.outlet_id)
  if (rostered) return { id: rostered, how: 'roster' }
  if (real(home)) return { id: home!, how: 'usual' }
  return sites.length === 1 ? { id: sites[0].id, how: 'only' } : null
}
/** outlet_id by timesheet id, every page read. */
export async function clockSites(bid: string, from: string, to: string, tz: string): Promise<Map<string, string | null>> {
  const w = venueDayWindow(from, to, tz), out = new Map<string, string | null>()
  for (let last = ''; ;) {
    let q = supabaseAdmin.from('pos_timesheets').select('id,outlet_id').eq('business_id', bid).gte('clock_in', w.from).lte('clock_in', w.to)
    if (last) q = q.gt('id', last)
    const { data, error } = await q.order('id').limit(REVENUE_PAGE_SIZE)
    if (error) throw new Error('pos_timesheets read failed: ' + error.message)
    const rows = (data ?? []) as Array<{ id: string; outlet_id: string | null }>
    for (const r of rows) out.set(r.id, r.outlet_id)
    if (rows.length < REVENUE_PAGE_SIZE) return out
    last = rows[rows.length - 1].id
  }
}
/** Completed sales by site in cents. '' = sales with no site on them. Same rule as revenue-snapshot.ts. */
async function salesBySite(bid: string, from: string, to: string, tz: string): Promise<Map<string, number>> {
  const w = venueDayWindow(from, to, tz), out = new Map<string, number>()
  for (let last = ''; ;) {
    let q = supabaseAdmin.from('pos_sales').select('id,total_amount,outlet_id').eq('business_id', bid).eq('status', 'completed').gte('created_at', w.from).lte('created_at', w.to)
    if (last) q = q.gt('id', last)
    const { data, error } = await q.order('id').limit(REVENUE_PAGE_SIZE)
    if (error) throw new Error('pos_sales read failed: ' + error.message)
    const rows = (data ?? []) as Array<{ id: string; total_amount: number | string | null; outlet_id: string | null }>
    for (const r of rows) out.set(r.outlet_id ?? '', (out.get(r.outlet_id ?? '') ?? 0) + Math.round(Number(r.total_amount ?? 0) * 100))
    if (rows.length < REVENUE_PAGE_SIZE) return out
    last = rows[rows.length - 1].id
  }
}

export interface SitePerson { id: string; name: string; position: string | null; home: string | null; also: string[] }
export async function loadSitePeople(bid: string): Promise<SitePerson[]> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,position,custom_fields,status,end_date').eq('business_id', bid).neq('status', 'terminated').order('first_name')
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return ((data ?? []) as Array<{ id: string; first_name: string; last_name: string; position: string | null; custom_fields: unknown; end_date: string | null }>).filter(p => !p.end_date).map(p => { const hr = readHr(p.custom_fields); return { id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), position: p.position, home: hr.home_outlet, also: hr.outlets } })
}

export interface SiteWeek {
  id: string | null; name: string; budget_cents: number | null
  rostered_hours: number; rostered_cents: number; rostered_unknown: number; published: boolean | null
  worked_hours: number; worked_cents: number; worked_unknown: number; assumed: number; sales_cents: number | null
  /** People on here who usually work somewhere else, with their hours. */
  lent: Array<{ name: string; hours: number }>
}
/** One line for each site, plus one for what has no site on record. Rostered counts drafts, and says so. */
export async function siteWeek(bid: string, weekStart: string, now = new Date()): Promise<{ week: string; sites: SiteWeek[] }> {
  const week = mondayOf(weekStart), end = addDaysYmd(week, 6), tz = await resolveBusinessTimezone(bid)
  const [sites, people, rules, rosterQ, days, clock, sales] = await Promise.all([
    loadSites(bid), loadSitePeople(bid), loadTeamRules(bid),
    supabaseAdmin.from('pos_rosters').select('outlet_id,shifts,published,status').eq('business_id', bid).eq('week_start', week),
    loadCheckedDays(bid, week, end, { now }), clockSites(bid, week, end, tz), salesBySite(bid, week, end, tz),
  ])
  if (rosterQ.error) throw new Error('pos_rosters read failed: ' + rosterQ.error.message)
  const home = new Map(people.map(p => [p.id, p.home])), published = days.team.shifts.filter(s => s.published)
  const line = (id: string | null, name: string): SiteWeek => ({ id, name, budget_cents: id ? rules.outlet_budget_cents[id] ?? null : null, rostered_hours: 0, rostered_cents: 0, rostered_unknown: 0, published: null, worked_hours: 0, worked_cents: 0, worked_unknown: 0, assumed: 0, sales_cents: null, lent: [] })
  const out = new Map<string, SiteWeek>(sites.map(s => [s.id, line(s.id, s.name)])), none = line(null, 'No site on record')
  for (const r of (rosterQ.data ?? []) as Array<{ outlet_id: string; shifts: unknown; published: boolean | null; status: string | null }>) {
    const t = out.get(r.outlet_id); if (!t) continue
    const shifts = usableShifts(r.shifts, tz).shifts.filter(s => !s.absent)
    if (shifts.length) t.published = r.published === true || r.status === 'published'
    for (const s of shifts) { t.rostered_hours += s.hours; if (s.cost_cents > 0 && !s.pay_flags?.includes('rate_unknown')) t.rostered_cents += s.cost_cents; else t.rostered_unknown++ }
  }
  const lent = new Map<string, number>()
  for (const s of days.sheets) {
    if (s.hours === null) continue
    const at = siteFor({ outlet_id: clock.get(s.id) ?? null, staff_member_id: s.staff_member_id, wall: `${s.date}T${s.from}` }, published, home.get(s.staff_member_id ?? '') ?? null, sites), t = at ? out.get(at.id)! : none
    t.worked_hours += s.hours
    if (s.pay_cents === null) t.worked_unknown++; else t.worked_cents += s.pay_cents
    if (at?.how === 'usual') t.assumed++
    const usual = home.get(s.staff_member_id ?? '')
    if (at && usual && usual !== at.id) lent.set(at.id + '|' + s.name, (lent.get(at.id + '|' + s.name) ?? 0) + s.hours)
  }
  for (const [k, hours] of lent) { const [id, name] = k.split('|'); out.get(id)!.lent.push({ name, hours: +hours.toFixed(2) }) }
  for (const [id, cents] of sales) { const t = id ? out.get(id) : none; if (t) t.sales_cents = (t.sales_cents ?? 0) + cents; else none.sales_cents = (none.sales_cents ?? 0) + cents }
  const all = [...out.values(), ...(none.worked_hours || none.sales_cents ? [none] : [])]
  for (const t of all) { t.rostered_hours = +t.rostered_hours.toFixed(2); t.worked_hours = +t.worked_hours.toFixed(2) }
  return { week, sites: all }
}
