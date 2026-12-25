/** TEAM-7 — the reads behind "Who is in now" (whos-in.ts). Facts only: clock records, the published roster, approved leave. Server only; the caller has checked who is asking. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from './award-pay'
import { phonesOf } from './dayline-load'
import { loadAbsences, loadTeamDays, shiftForClockIn } from './rostered'
import { venueDayWindow, venueToday } from './schedule-week'
import { breaksOf, clockState } from './time-clock'
import { whosIn, type InRow, type InSheet } from './whos-in'

export interface WhosIn {
  /** Venue HH:MM this was worked out. */ at: string; today: string; rows: InRow[]; areas: string[]
  /** Clocked in by a name that is on no staff record, and for how long. */ unlinked: Array<{ name: string; since: string; minutes: number }>
  /** Rostered today and not on the active team, so in nobody's row. */ others: Array<{ name: string; start: string; end: string }>
  /** Today has shifts staff cannot see yet, so nobody is called late for them. */ draft: boolean
  /** Those shifts, by start. */ drafted: Array<{ name: string; start: string; end: string }>
  /** The owner only; null for a manager. */ phones: Record<string, string> | null
}

export async function loadWhosIn(bid: string, owner: boolean, now = new Date()): Promise<WhosIn> {
  const tz = await resolveBusinessTimezone(bid), today = venueToday(tz, now), before = addDaysYmd(today, -1), w = venueDayWindow(before, today, tz)
  const [staffQ, areaQ, sheetQ, days, off, phones] = await Promise.all([
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,department').eq('business_id', bid).eq('status', 'active').order('first_name').limit(300),
    supabaseAdmin.from('staff_areas').select('name').eq('business_id', bid).eq('is_active', true).order('sort_order').limit(60),
    allRows(supabaseAdmin.from('pos_timesheets').select('id,staff_member_id,staff_name,clock_in,clock_out,allowances').eq('business_id', bid).gte('clock_in', w.from).lte('clock_in', w.to).order('clock_in').order('id')),
    loadTeamDays(bid, before, today, tz), loadAbsences(bid, today, today), owner ? phonesOf(bid) : Promise.resolve(null),
  ])
  for (const [t, q] of [['staff_members', staffQ], ['staff_areas', areaQ], ['pos_timesheets', sheetQ]] as const) if (q.error) throw new Error(`${t} read failed: ${q.error.message}`)
  const people = ((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string | null; preferred_name: string | null; department: string | null }>).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name ?? ''}`.trim(), first: p.preferred_name || p.first_name, department: p.department?.trim() || null }))
  const raw = (sheetQ.data ?? []) as Array<{ staff_member_id: string | null; staff_name: string; clock_in: string; clock_out: string | null; allowances: unknown }>, at = now.toISOString(), wall = (iso: string) => localWallClock(iso, tz)
  const sheets = raw.map((s): InSheet & { name: string } => { const b = breaksOf(s.allowances).filter(x => !x.end).pop(); return { staff_member_id: s.staff_member_id, name: s.staff_name, in: wall(s.clock_in), out: s.clock_out ? wall(s.clock_out) : null, state: clockState(s, at), break_since: b ? wall(b.start) : null } })
  const nowWall = wall(at), mins = (a: string) => Math.max(0, Math.round((Date.parse(nowWall.slice(0, 16) + ':00Z') - Date.parse(a.slice(0, 16) + ':00Z')) / 60_000)), todays = days.shifts.filter(s => !s.absent && s.start_time.slice(0, 10) === today), team = new Set(people.map(p => p.id)), brief = (s: (typeof todays)[number]) => ({ name: s.staff_name, start: s.start_time, end: s.end_time })
  return {
    at: nowWall.slice(11, 16), today, areas: ((areaQ.data ?? []) as Array<{ name: string }>).map(a => a.name), phones,
    draft: todays.some(s => !s.published), drafted: todays.filter(s => !s.published).map(brief), others: todays.filter(s => s.published && !team.has(s.staff_member_id)).map(brief),
    unlinked: sheets.filter(s => !s.staff_member_id && (s.state === 'working' || s.state === 'on_break')).map(s => ({ name: s.name, since: s.in, minutes: mins(s.in) })),
    rows: whosIn({ now: nowWall, people, sheets, leave: off.leave, shifts: days.shifts.filter(s => s.published && s.staff_member_id), match: (l, id, t) => shiftForClockIn(l, id, t) }),
  }
}
