/**
 * TEAM-3 — the rows behind each staff report, read fresh from the records every time. Every read checks its error and pages
 * past the 1,000-row limit, so a long period is never quietly cut short. Notes say what is missing. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { getRevenueByDay } from '@/lib/aria/revenue-snapshot'
import { localWallClock } from './award-pay'
import { loadLeaveOverview } from './leave-balance'
import { loadPeople, loadTeam, working, type Person } from './people-store'
import { loadTeamDays, shiftForClockIn } from './rostered'
import { clockSites, loadSitePeople, loadSites, siteFor } from './sites'
import { mondayOf, venueDayWindow, venueToday } from './schedule-week'
import { currentDocs, DOC_TYPES, expiryState, loadStaffDocs } from './staff-docs'
import { allRows } from '@/lib/pos/read-all'
import { historyLines, loadCheckedDays } from './timesheet-check-load'
import type { Checked } from './timesheet-check'
import type { RosteredShift } from './rostered'
import { ymdDiffDays } from '@/lib/date-au'
import { readHr } from './person-hr'
import { checkWeek } from './roster-check-load'
import type { BreachKind } from './roster-check'
import { readWeek } from './roster-store'
import { loadAbsences, type LeaveSpan } from './rostered'
import { periodDates, WEEKDAYS, type ReportDef, type Row } from './report-builder'

const KIND: Record<string, string> = { full_time: 'Full-time', part_time: 'Part-time', casual: 'Casual', contractor: 'Contractor', volunteer: 'Volunteer' }
const weekday = (ymd: string) => WEEKDAYS[(new Date(ymd + 'T12:00:00Z').getUTCDay() + 6) % 7]
const LATE = 5
export interface ReportData { rows: Row[]; notes: string[]; period: { from: string; to: string } | null }

const about = (p: Person | undefined, fallback: string | null = null) => ({ person: p?.name ?? fallback, position: p?.position ?? null, kind: p?.employment_type ? KIND[p.employment_type] ?? p.employment_type : null })

const RULE: Record<BreachKind, string> = { rest: 'Rest between shifts', min_shift: 'Shortest shift', day_hours: 'Hours in a day', week_hours: 'Hours in a week', meal_break: 'Meal break', on_leave: 'On leave', certificate: 'Certificate', training: 'Training', under_18: 'Under 18', short_notice: 'Short notice', two_places: 'Two places at once', cover: 'Cover', break_time: 'Break time', not_checked: 'Could not be checked' }
const LEAVE: Record<string, string> = { annual: 'annual leave', sick: 'sick leave', personal: 'personal leave', parental: 'parental leave', long_service: 'long service leave', unpaid: 'unpaid leave', compassionate: 'compassionate leave', other: 'leave' }
const leaveWord = (t: string) => LEAVE[t] ?? t.replace(/_/g, ' '), hm = (iso: string) => iso.slice(11, 16), each = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to; d = addDaysYmd(d, 1)) out.push(d); return out }
const onLeave = (leave: LeaveSpan[], id: string, d: string) => leave.find(l => l.staff_id === id && l.status === 'approved' && l.start_date <= d && l.end_date >= d)
const partWords = (l: LeaveSpan) => leaveWord(l.leave_type) + (l.part ? ` ${l.part.from} to ${l.part.to}` : '')

/** TEAM-7 (bar 30) — the reports read off the roster and the leave book. The roster is as it is saved: a change waiting to be published is not in it. */
async function planned(bid: string, set: 'roster' | 'week' | 'day' | 'agreed' | 'rules' | 'short' | 'away', from: string, to: string, tz: string, team: Person[], notes: string[]): Promise<Row[]> {
  const by = new Map(team.map(p => [p.id, p])), here = team.filter(working), name = (id: string) => by.get(id)?.name ?? 'Someone who has left'
  if (set === 'away') {
    const { leave } = await loadAbsences(bid, from, to), words = (ls: LeaveSpan[]) => ls.map(l => `${name(l.staff_id)} (${partWords(l)})`).sort().join(', ') || null
    const rows = each(from, to).flatMap(d => { const on = leave.filter(l => l.start_date <= d && l.end_date >= d), yes = on.filter(l => l.status === 'approved'), ask = on.filter(l => l.status === 'pending'); return on.length ? [{ date: d, weekday: weekday(d), off: words(yes), asked: words(ask), people: new Set(on.map(l => l.staff_id)).size }] : [] })
    notes.push('Days with nobody away are left out.')
    return rows
  }
  if (set === 'rules' || set === 'short') {
    const sites = await loadSites(bid), out: Row[] = []
    for (let w = mondayOf(from); w <= to; w = addDaysYmd(w, 7)) for (const site of sites.length ? sites.map(s => s.id) : [null]) {
      const r = await readWeek(supabaseAdmin, bid, w, tz, site)
      if (!r.shifts.length) continue
      const shift = new Map(r.shifts.map(s => [s.id, s]))
      for (const b of (await checkWeek(bid, w, r.shifts, site)).breaches) {
        if (b.date < from || b.date > to || (set === 'short' && b.kind !== 'min_shift')) continue
        const s = b.shift_id ? shift.get(b.shift_id) : undefined, p = b.staff_member_id ? by.get(b.staff_member_id) : undefined
        out.push({ date: b.date, weekday: weekday(b.date), ...about(p, b.staff_member_id ? s?.staff_name ?? null : null), rule: RULE[b.kind], level: b.level === 'breach' ? 'Broken' : 'Worth a look', words: b.text, start: s ? hm(s.start_time) : null, finish: s ? hm(s.end_time) : null, hours: s?.hours ?? null, count: 1 })
      }
    }
    if (set === 'short') notes.push('Short means under the shortest shift the award allows for that person. Full-time people have no such rule.')
    return out
  }
  const days = await loadTeamDays(bid, from, to, tz), shifts = days.shifts.filter(s => !s.absent), draft = shifts.filter(s => !s.published).length
  if (draft) notes.push(`${draft} of these ${draft === 1 ? 'shifts is' : 'shifts are'} on a draft that staff cannot see yet.`)
  if (set === 'roster') return shifts.map(s => ({ date: s.start_time.slice(0, 10), weekday: weekday(s.start_time.slice(0, 10)), ...about(by.get(s.staff_member_id), s.staff_name), start: hm(s.start_time), finish: hm(s.end_time), break_min: s.break_minutes, hours: s.hours, area: s.area_name, state: s.published ? 'Yes' : 'No, a draft', count: 1 }))
  // Everyone on the team is on these, working or not, and anyone else who is still on the roster.
  const crew = [...here, ...[...new Set(shifts.map(s => s.staff_member_id))].filter(id => !here.some(p => p.id === id)).map(id => ({ ...(by.get(id) ?? { employment_type: null, position: null }), id, name: by.get(id)?.name ?? shifts.find(s => s.staff_member_id === id)!.staff_name }) as Person)]
  const mine = new Map<string, RosteredShift[]>(); for (const s of shifts) { const k = s.staff_member_id + s.start_time.slice(0, 10); mine.set(k, [...(mine.get(k) ?? []), s]) }
  const sum = (ss: RosteredShift[]) => +ss.reduce((t, s) => t + s.hours, 0).toFixed(2), times = (ss: RosteredShift[]) => ss.map(s => `${hm(s.start_time)}-${hm(s.end_time)}`).join(', ')
  if (set === 'agreed') {
    const { data, error } = await supabaseAdmin.from('staff_members').select('id,employment_type,custom_fields').eq('business_id', bid)
    if (error) throw new Error('staff_members read failed: ' + error.message)
    // Casual people have no agreed hours. A full-timer's 38 is only used when it is on their file.
    const agreed = new Map(((data ?? []) as Array<{ id: string; employment_type: string | null; custom_fields: unknown }>).map(m => [m.id, m.employment_type === 'casual' ? null : readHr(m.custom_fields).week_hours])), none = here.filter(p => p.employment_type !== 'casual' && !agreed.get(p.id))
    if (none.length) notes.push(`No agreed hours on file for ${none.map(p => p.name).join(', ')}.`)
    if (here.some(p => p.employment_type === 'casual')) notes.push('Casual people have no agreed hours, so there is no difference to show for them.')
    const out: Row[] = []
    for (let w = mondayOf(from); w <= to; w = addDaysYmd(w, 7)) for (const p of crew) { const ss = shifts.filter(s => s.staff_member_id === p.id && s.start_time.slice(0, 10) >= w && s.start_time.slice(0, 10) <= addDaysYmd(w, 6)); out.push({ week: w, ...about(p), agreed: agreed.get(p.id) || null, rostered: sum(ss), shifts: ss.length }) }
    if (from !== mondayOf(from) || to !== addDaysYmd(mondayOf(to), 6)) notes.push('These dates cut a week short, so agreed hours for it are more than the days shown.')
    return out
  }
  const { leave } = await loadAbsences(bid, from, to)
  if (set === 'week') {
    const out: Row[] = []
    for (let w = mondayOf(from); w <= to; w = addDaysYmd(w, 7)) {
      for (const p of crew) { const week = each(w, addDaysYmd(w, 6)), got = week.map(d => mine.get(p.id + d) ?? []); out.push({ week: w, ...about(p), ...Object.fromEntries(week.map((d, i) => { const l = onLeave(leave, p.id, d); return [weekday(d).slice(0, 3).toLowerCase(), [times(got[i]), l ? partWords(l) : ''].filter(Boolean).join(', ') || null] })), hours: sum(got.flat()) }) }
      const open = days.open.filter(o => o.date >= w && o.date <= addDaysYmd(w, 6))
      if (open.length) notes.push(`${open.length} open ${open.length === 1 ? 'shift' : 'shifts'} still to fill: ${open.map(o => `${weekday(o.date).slice(0, 3)} ${hm(o.start_time)}-${hm(o.end_time)}`).join(', ')}.`)
    }
    return out
  }
  const { data: phones, error: phoneErr } = await supabaseAdmin.from('staff_members').select('id,mobile').eq('business_id', bid)
  if (phoneErr) throw new Error('staff_members read failed: ' + phoneErr.message)
  const phone = new Map(((phones ?? []) as Array<{ id: string; mobile: string | null }>).map(p => [p.id, p.mobile || null]))
  for (const o of days.open) notes.push(`Open shift still to fill: ${weekday(o.date)} ${hm(o.start_time)}-${hm(o.end_time)}${o.role ? `, ${o.role}` : ''}.`)
  return each(from, to).flatMap(d => crew.map(p => { const ss = mine.get(p.id + d) ?? [], l = onLeave(leave, p.id, d); return { date: d, weekday: weekday(d), ...about(p), shift: times(ss) || null, break: ss.map(s => (s.break_minutes ? `${s.break_minutes} min${s.break_at ? ' at ' + (s.break_at.includes('T') ? hm(s.break_at) : s.break_at.slice(0, 5)) : ''}` : '')).filter(Boolean).join(', ') || (ss.length ? null : ''), area: ss.length ? [...new Set(ss.map(s => s.area_name).filter(Boolean))].join(', ') || null : '', state: l ? partWords(l)[0].toUpperCase() + partWords(l).slice(1) : '', phone: phone.get(p.id) ?? null, hours: sum(ss) } }))
}

/** Two weeks at a time: loadCheckedDays reads at most 1,000 timesheets in one go. */
async function days(bid: string, from: string, to: string, now: Date): Promise<{ sheets: Checked[]; shifts: RosteredShift[] }> {
  const sheets: Checked[] = [], shifts = new Map<string, RosteredShift>()
  for (let a = from; a <= to; a = addDaysYmd(a, 14)) {
    const b = addDaysYmd(a, 13) < to ? addDaysYmd(a, 13) : to, d = await loadCheckedDays(bid, a, b, { now })
    if (d.sheets.length >= 1000) throw new Error('too many timesheets in two weeks to report without missing some')
    sheets.push(...d.sheets)
    for (const s of d.team.shifts) if (s.published && s.start_time.slice(0, 10) >= from && s.start_time.slice(0, 10) <= to) shifts.set(s.week_start + s.id, s)
  }
  return { sheets, shifts: [...shifts.values()] }
}
/** Completed sales by venue date and hour, in cents, from the canonical revenue read. */
async function salesByHour(bid: string, from: string, to: string, tz: string): Promise<Map<string, number>> {
  return new Map((await getRevenueByDay(bid, from, to, tz)).flatMap(d => Object.entries(d.by_hour).map(([h, v]) => [`${d.date}T${h.padStart(2, '0')}`, Math.round(v * 100)] as const)))
}
/** A shift's hours and wages shared over the clock hours it touched, by the minute. */
export function spread(date: string, from: string, to: string, hours: number, cents: number | null): Array<{ key: string; hours: number; cents: number | null }> {
  const a = Date.parse(`${date}T${from}:00Z`); let b = Date.parse(`${date}T${to}:00Z`); if (b <= a) b += 86_400_000
  const out: Array<{ key: string; hours: number; cents: number | null }> = []
  for (let t = a; t < b;) { const next = Math.min(b, (Math.floor(t / 3600_000) + 1) * 3600_000), part = (next - t) / (b - a); out.push({ key: new Date(t).toISOString().slice(0, 13), hours: hours * part, cents: cents === null ? null : cents * part }); t = next }
  return out
}

/** One person's last eight weeks, counted from the published roster and the clock. Facts in words; never a score or a rank. */
export async function timekeeping(bid: string, staffId: string, now = new Date()): Promise<string> {
  const tz = await resolveBusinessTimezone(bid), today = venueToday(tz, now), { sheets, shifts } = await days(bid, addDaysYmd(today, -56), today, now), wall = localWallClock(now.toISOString(), tz)
  const mine = shifts.filter(s => s.staff_member_id === staffId && s.end_time <= wall), clock = sheets.filter(s => s.staff_member_id === staffId)
  if (!mine.length) return clock.length ? `clocked on ${clock.length} ${clock.length === 1 ? 'time' : 'times'}. No published roster to compare with.` : 'nothing on the roster or the clock.'
  if (!sheets.length) return `rostered ${mine.length} ${mine.length === 1 ? 'time' : 'times'}. Nobody uses the clock, so Aria cannot say who was on time.`
  const hit = new Map<string, Checked>()
  for (const c of clock) { const m = shiftForClockIn(mine, staffId, `${c.date}T${c.from}`); if (m && !hit.has(m.week_start + m.id)) hit.set(m.week_start + m.id, c) }
  const late = [...hit.values()].filter(c => (c.late_min ?? 0) > LATE).length, none = mine.length - hit.size, n = (x: number) => `${x} ${x === 1 ? 'shift' : 'shifts'}`
  return `rostered for ${n(mine.length)}. On time for ${hit.size - late}, more than ${LATE} minutes late for ${late}${none ? `, no clock-in for ${none} (they may have worked and forgotten)` : ''}.`
}

export interface TurnedUp { from: string; to: string; rostered: number; /** null = nobody at all clocked on in these dates, so who worked cannot be said. */ worked: number | null; late: number | null; no_clock: number | null; clock_ins: number; hours: number }
/** M169 — one person's own shifts over some dates, by the same rule as "Attendance and lateness". Facts only: no percentage, and nobody is set beside anybody else. */
export async function turnedUp(bid: string, staffId: string, from: string, to: string, now = new Date()): Promise<TurnedUp> {
  const tz = await resolveBusinessTimezone(bid), wall = localWallClock(now.toISOString(), tz), d = await days(bid, from, to, now), clocks = d.sheets.length > 0
  const past = d.shifts.filter(s => s.staff_member_id === staffId && s.end_time <= wall), mine = d.sheets.filter(s => s.staff_member_id === staffId), hit = new Map<string, Checked>()
  for (const s of mine) { const m = shiftForClockIn(past, staffId, `${s.date}T${s.from}`); if (m && !hit.has(m.week_start + m.id)) hit.set(m.week_start + m.id, s) }
  return { from, to, rostered: past.length, worked: clocks ? hit.size : null, late: clocks ? [...hit.values()].filter(c => Math.round(c.late_min ?? 0) > LATE).length : null, no_clock: clocks ? past.length - hit.size : null, clock_ins: mine.length, hours: +mine.reduce((t, s) => t + (s.hours ?? 0), 0).toFixed(1) }
}

export async function loadReport(bid: string, def: ReportDef, now = new Date()): Promise<ReportData | { error: string }> {
  const tz = await resolveBusinessTimezone(bid), today = venueToday(tz, now), team = await loadTeam(bid), by = new Map(team.map(p => [p.id, p])), notes: string[] = []
  if (def.dataset === 'leave') {
    const o = await loadLeaveOverview(bid, now), value = new Map(o.liability.people.map(p => [p.staff_member_id, p]))
    const set = new Set(o.balances.map(b => b.staff_member_id)), none = team.filter(p => working(p) && !set.has(p.id) && p.employment_type !== 'casual')
    if (none.length) notes.push(`No leave balance is set for ${none.map(p => p.name).join(', ')}, so they are not here. Set it under Leave, Balances.`)
    const casual = team.filter(p => working(p) && p.employment_type === 'casual').length
    if (casual) notes.push(`${casual} casual ${casual === 1 ? 'person is' : 'people are'} left out: casuals do not build up annual or sick leave.`)
    notes.push('Cost to pay out is annual leave at the base rate, without loading. Sick leave is not paid out when someone leaves.')
    return { period: null, notes, rows: o.balances.map(b => { const v = b.leave_type === 'annual' ? value.get(b.staff_member_id) : undefined; return { ...about(by.get(b.staff_member_id)), leave: b.leave_type === 'annual' ? 'Annual' : b.leave_type === 'sick' || b.leave_type === 'personal' ? 'Sick and carer’s' : b.leave_type.replace(/_/g, ' '), days: b.remaining_days, hours: v ? v.hours : null, value: v ? v.cents : null } }) }
  }
  if (def.dataset === 'papers') {
    const docs = currentDocs(await loadStaffDocs(bid)).filter(d => { const p = by.get(d.staff_id); return p && working(p) })
    const without = team.filter(p => working(p) && !docs.some(d => d.staff_id === p.id))
    if (without.length) notes.push(`Nothing on file for ${without.map(p => p.name).join(', ')}.`)
    return { period: null, notes, rows: docs.map(d => { const e = expiryState(d.expiry, today); return { ...about(by.get(d.staff_id)), what: d.type in DOC_TYPES && d.type !== 'other' ? DOC_TYPES[d.type as keyof typeof DOC_TYPES] : d.name, expiry: d.expiry?.slice(0, 10) ?? null, state: e.words, days_left: d.expiry ? ymdDiffDays(today, d.expiry.slice(0, 10)) : null, checked: d.checked ? 'Yes' : 'No', count: 1 } }) }
  }
  if (def.dataset === 'contacts') {
    const { data, error } = await supabaseAdmin.from('staff_members').select('id,mobile,emergency_contact_name,emergency_contact_phone,emergency_contact_relationship').eq('business_id', bid)
    if (error) throw new Error('staff_members read failed: ' + error.message)
    const rows = ((data ?? []) as Array<Record<string, string | null>>).filter(r => { const p = by.get(String(r.id)); return p && working(p) }), none = rows.filter(r => !r.emergency_contact_name || !r.emergency_contact_phone)
    if (none.length) notes.push(`No full emergency contact for ${none.map(r => by.get(String(r.id))!.name).join(', ')}. They can add one in the staff app.`)
    return { period: null, notes, rows: rows.map(r => ({ ...about(by.get(String(r.id))), mobile: r.mobile || null, contact: r.emergency_contact_name || null, relation: r.emergency_contact_relationship || null, phone: r.emergency_contact_phone || null })) }
  }
  const period = periodDates(def.period, today)
  if (typeof period === 'string') return { error: period }
  const { from, to } = period

  if (['roster', 'week', 'day', 'agreed', 'rules', 'short', 'away'].includes(def.dataset)) {
    if (def.dataset === 'day' && ymdDiffDays(from, to) > 6) return { error: 'Pick 7 days or fewer for this one.' }
    return { period, notes, rows: await planned(bid, def.dataset as Parameters<typeof planned>[1], from, to, tz, team, notes) }
  }

  // The timecard's own history lines, straight off the timesheets: working out everyone's pay for four weeks to list the changes took most of this report's time.
  if (def.dataset === 'edits') {
    const w = venueDayWindow(from, to, tz), { data, error } = await allRows(supabaseAdmin.from('pos_timesheets').select('id,staff_member_id,staff_name,clock_in,allowances').eq('business_id', bid).gte('clock_in', w.from).lte('clock_in', w.to).order('clock_in').order('id'))
    if (error) throw new Error('pos_timesheets read failed: ' + error.message)
    return { period, notes: ['Dates are the day that was worked. Each line says when it was changed.'], rows: ((data ?? []) as Array<{ staff_member_id: string | null; staff_name: string | null; clock_in: string; allowances: unknown }>).flatMap(s => { const date = localWallClock(s.clock_in, tz).slice(0, 10); return historyLines(s.allowances, tz).map(words => ({ date, weekday: weekday(date), ...about(by.get(s.staff_member_id ?? ''), s.staff_name), words, count: 1 })) }) }
  }

  if (def.dataset === 'people') {
    const files = (await loadPeople(bid)).people, months = (a: string, b: string) => +(ymdDiffDays(a, b) / 30.4375).toFixed(1)
    const gone = team.filter(p => p.status === 'terminated' && !p.end_date), noStart = team.filter(p => working(p) && !p.start_date)
    if (gone.length) notes.push(`${gone.length} ${gone.length === 1 ? 'person' : 'people'} marked as left with no last day on file: not counted.`)
    if (noStart.length) notes.push(`No start date on file for ${noStart.map(p => p.name).join(', ')}, so how long they have been here is not known.`)
    const here = team.filter(p => !gone.includes(p) && (!p.start_date || p.start_date <= to) && (!p.end_date || p.end_date >= from))
    const on = (d: string) => here.filter(p => (!p.start_date || p.start_date <= d) && (!p.end_date || p.end_date > d)).length
    const left = here.filter(p => p.end_date && p.end_date <= to).length, avg = (on(from) + on(to)) / 2
    if (avg > 0) notes.push(`${left} left out of an average of ${avg} on the team: ${(left / avg * 100).toFixed(0)}% turnover for these dates.`)
    return { period, notes, rows: here.map(p => ({ ...about(p), start: p.start_date, end: p.end_date, months: p.start_date ? months(p.start_date, p.end_date && p.end_date < today ? p.end_date : today) : null, how: files[p.id]?.leaving?.how ?? (p.end_date ? null : 'Still here'), joined: p.start_date && p.start_date >= from ? 1 : 0, left: p.end_date && p.end_date <= to ? 1 : 0, count: 1 })) }
  }

  if (def.dataset === 'jobs') {
    const wall = localWallClock(now.toISOString(), tz), out: Row[] = []
    for (let a = from; a <= to; a = addDaysYmd(a, 28)) for (const s of (await loadTeamDays(bid, a, addDaysYmd(a, 27) < to ? addDaysYmd(a, 27) : to, tz)).shifts) {
      if (!s.published || s.start_time > wall) continue
      const date = s.start_time.slice(0, 10)
      for (const t of s.tasks ?? []) out.push({ date, weekday: weekday(date), ...about(by.get(s.staff_member_id), s.staff_name), job: t.title, state: t.done_at ? 'Done' : 'Not ticked', at: t.done_at ? localWallClock(t.done_at, tz).slice(11, 16) : null, jobs: 1, done: t.done_at ? 1 : 0 })
    }
    notes.push('A job not ticked may still have been done.')
    return { period, notes, rows: out }
  }

  const { sheets, shifts } = await days(bid, from, to, now), done = sheets.filter(s => s.hours !== null), running = sheets.length - done.length
  const noRate = done.filter(s => s.pay_cents === null).length
  if (running) notes.push(`${running} ${running === 1 ? 'timesheet has' : 'timesheets have'} no finish time, so the hours and wages are not counted.`)
  if (noRate && def.dataset !== 'attendance') notes.push(`${noRate} ${noRate === 1 ? 'shift has' : 'shifts have'} no pay rate on file. Those wages are not on record, not zero.`)

  if (def.dataset === 'shifts') {
    const [clock, sites, crew] = await Promise.all([clockSites(bid, from, to, tz), loadSites(bid), loadSitePeople(bid)]), home = new Map(crew.map(p => [p.id, p.home])), HOW = { clock: 'The clock', roster: 'The roster', usual: 'Where they usually work', only: 'Your only site' }
    const at = (s: Checked) => siteFor({ outlet_id: clock.get(s.id) ?? null, staff_member_id: s.staff_member_id, wall: `${s.date}T${s.from}` }, shifts, home.get(s.staff_member_id ?? '') ?? null, sites)
    return { period, notes, rows: sheets.map(s => { const w = at(s); return { date: s.date, weekday: weekday(s.date), ...about(by.get(s.staff_member_id ?? ''), s.name), outlet: w ? sites.find(x => x.id === w.id)?.name ?? null : null, outlet_how: w ? HOW[w.how] : null, start: s.from, finish: s.to, planned: s.planned, hours: s.hours, wages: s.pay_cents, late_min: s.late_min == null ? null : Math.max(0, Math.round(s.late_min)), approved: s.approved ? 'Yes' : 'No', look: s.issues.map(i => i.text).join(' ') || null, count: 1 } }) }
  }
  if (def.dataset === 'attendance') {
    const nowWall = localWallClock(now.toISOString(), tz), past = shifts.filter(s => s.staff_member_id && s.end_time <= nowWall), clocks = sheets.length > 0
    if (!past.length) notes.push('No published roster has finished in these dates, so there is nothing to compare with.')
    else if (!clocks) notes.push('Nobody clocked on in these dates, so Aria cannot say who worked.')
    notes.push('“No clock-in” means just that. They may have worked and forgotten.')
    const hit = new Map<string, Checked>()
    for (const s of sheets) { const m = shiftForClockIn(past, s.staff_member_id, `${s.date}T${s.from}`); if (m && !hit.has(m.week_start + m.id)) hit.set(m.week_start + m.id, s) }
    return { period, notes, rows: past.map(s => { const c = hit.get(s.week_start + s.id), date = s.start_time.slice(0, 10), late = c ? Math.max(0, Math.round(c.late_min ?? 0)) : null; return { date, weekday: weekday(date), ...about(by.get(s.staff_member_id), s.staff_name), planned: `${s.start_time.slice(11, 16)}–${s.end_time.slice(11, 16)}`, outcome: !clocks ? null : c ? (late! > LATE ? 'Worked, late' : 'Worked') : 'No clock-in', late_min: late, rostered: 1, worked: clocks ? (c ? 1 : 0) : null, late: clocks ? (late !== null && late > LATE ? 1 : 0) : null, no_clock: clocks ? (c ? 0 : 1) : null } }) }
  }
  if (def.dataset === 'weeks') {
    const rows = new Map<string, Row & { set: Set<string>; gap: boolean }>()
    const at = (week: string, id: string | null, name: string) => { const k = week + '|' + (id ?? name); let r = rows.get(k); if (!r) { r = { week, ...about(by.get(id ?? ''), name), rostered_hours: 0, worked_hours: 0, over_38: 0, days: 0, wages: 0, set: new Set(), gap: false } as unknown as Row & { set: Set<string>; gap: boolean }; rows.set(k, r) } return r }
    for (const s of shifts) { if (!s.staff_member_id) continue; const r = at(mondayOf(s.start_time.slice(0, 10)), s.staff_member_id, s.staff_name); r.rostered_hours = Number(r.rostered_hours) + Math.max(0, (Date.parse(s.end_time.slice(0, 16) + ':00Z') - Date.parse(s.start_time.slice(0, 16) + ':00Z')) / 3600_000 - (Number(s.break_minutes) || 0) / 60) }
    for (const s of done) { const r = at(mondayOf(s.date), s.staff_member_id, s.name); r.worked_hours = Number(r.worked_hours) + (s.hours ?? 0); r.set.add(s.date); if (s.pay_cents === null) r.gap = true; else r.wages = Number(r.wages) + s.pay_cents }
    if (mondayOf(from) !== from || addDaysYmd(mondayOf(to), 6) !== to) notes.push('The first or last week is only part of a week, so it can look short.')
    notes.push('Hours past 38 is a plain count for the week. An award can call hours overtime sooner, for example past a long day.')
    return { period, notes, rows: [...rows.values()].map(({ set, gap, ...r }) => ({ ...r, days: set.size, wages: gap ? null : r.wages, over_38: Math.max(0, +(Number(r.worked_hours) - 38).toFixed(2)) })) as Row[] }
  }
  const sales = await salesByHour(bid, from, to, tz), cells = new Map<string, { hours: number; cents: number | null }>()
  for (const s of done) for (const p of spread(s.date, s.from, s.to!, s.hours!, s.pay_cents)) { const c = cells.get(p.key) ?? { hours: 0, cents: 0 }; cells.set(p.key, { hours: c.hours + p.hours, cents: c.cents === null || p.cents === null ? null : c.cents + p.cents }) }
  notes.push('A shift’s wages are shared evenly over the hours it covered. Salaried people with no timesheets are not counted.')
  return { period, notes, rows: [...new Set([...sales.keys(), ...cells.keys()])].sort().map(k => { const c = cells.get(k); return { date: k.slice(0, 10), weekday: weekday(k.slice(0, 10)), hour: k.slice(11, 13) + ':00', sales: sales.get(k) ?? 0, wages: c ? (c.cents === null ? null : Math.round(c.cents)) : 0, staff_hours: +(c?.hours ?? 0).toFixed(2) } }) }
}
