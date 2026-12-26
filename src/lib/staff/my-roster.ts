/** TEAM-8 — my roster: four weeks back, this one, and four ahead, in one answer. Everything in it is this person's own, or a first name. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { myAsks, type MyAsk } from './my-asks'
import { myWeeks, type MyWeek } from './my-days'
import { ownShifts, siteNames, type OwnShift, type PortalIdentity } from './portal'
import { shiftInstant } from './roster-shape'
import type { RosteredShift } from './rostered'
import { venueMonday } from './schedule-week'
import { stageOf } from './shift-requests'
import { loadPicture, loadRequests } from './shift-requests-store'
import { readTeamSettings } from './team-settings'

export const WEEKS_BACK = 4, WEEKS_AHEAD = 4
export interface MyRoster { /** When this was read: said on the page when a kept copy is shown. */ now: string; timezone: string; today: string; monday: string; weeks: MyWeek[]; shifts: OwnShift[]; with: Record<string, string[]>; asks: MyAsk[] }

/** First names of whoever is on at the same time and place, those in the same area first: they are who this person will stand beside. */
export function matesOf(s: Pick<OwnShift, 'shift_id' | 'start_time' | 'end_time'>, all: RosteredShift[], me: string, first: (id: string) => string | undefined): string[] {
  const own = all.find(o => o.id === s.shift_id), site = own?.outlet_id, near = (o: RosteredShift) => Number(!(own?.area_name && o.area_name === own.area_name))
  return [...new Set(all.filter(o => o.published && o.staff_member_id !== me && !o.declined_at && !o.absent && (!site || !o.outlet_id || o.outlet_id === site) && o.start_time < s.end_time && o.end_time > s.start_time).sort((a, b) => near(a) - near(b)).map(o => first(o.staff_member_id) ?? o.staff_name.split(' ')[0]))]
}

export async function loadMyRoster(id: PortalIdentity, now = new Date()): Promise<MyRoster> {
  const bid = id.business_id, me = id.staff_member_id
  const tz = await resolveBusinessTimezone(bid), monday = venueMonday(tz, now), from = addDaysYmd(monday, -7 * WEEKS_BACK), weeks = WEEKS_BACK + 1 + WEEKS_AHEAD, to = addDaysYmd(from, weeks * 7 - 1)
  const [pic, settings, sites, requests, staffQ] = await Promise.all([
    loadPicture(bid, from, to, now), readTeamSettings(bid), siteNames(bid), loadRequests(bid, monday),
    supabaseAdmin.from('staff_members').select('id,first_name,preferred_name').eq('business_id', bid),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const firsts = new Map(((staffQ.data ?? []) as Array<{ id: string; first_name: string; preferred_name: string | null }>).map(p => [p.id, p.preferred_name || p.first_name])), name = (x: string | null) => (x === me ? 'You' : (x && firsts.get(x)) || 'Someone')
  const shifts = ownShifts(pic.days, me, settings.job_lists, sites).filter(s => s.start_time.slice(0, 10) >= from && s.start_time.slice(0, 10) <= to)
  const live = requests.filter(r => r.requester_id === me && stageOf(r) !== 'done' && shiftInstant(r.detail.shift.start, tz).getTime() > now.getTime())
  return {
    now: now.toISOString(), timezone: tz, today: pic.today, monday, shifts, weeks: myWeeks({ from, weeks, me, shifts, leave: pic.leave, unavailable: pic.unavailable, out: pic.days.publishedWeeks }),
    with: Object.fromEntries(shifts.map(s => [s.shift_id, matesOf(s, pic.days.shifts, me, x => firsts.get(x))])), asks: myAsks(live, me, name, () => false),
  }
}
