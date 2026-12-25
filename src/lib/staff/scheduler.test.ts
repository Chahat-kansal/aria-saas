import { describe, it, expect } from 'vitest'
import { scheduleWeek, type ScheduleInput, type SchedulePerson } from './scheduler'
import { salesPattern } from './scheduler-load'
import { shiftInstant } from './roster-shape'
import { weekDatesFrom } from './schedule-week'
import type { HoursRow } from '@/lib/trading-hours'

/**
 * ROSTER-ONE P1 — the one scheduler. No model, so every rule is checked on real output.
 * Run under TZ=UTC, Australia/Perth and America/New_York: the answer must not depend on the server's zone.
 *
 * MUTATION CHECKS (each turns this file red): drop the 'rest' refusal; compare rest on wall-clock minutes;
 * drop the leave refusal; drop isUnavailable; ignore `booked`; roster public holidays without being asked;
 * use getHours() in salesPattern; drop MIN_SAMPLES; sort candidates without the hours key.
 */
const MEL = 'Australia/Melbourne', PER = 'Australia/Perth'
const team = (n: number, employment_type = 'casual'): SchedulePerson[] =>
  ['Ana', 'Ben', 'Cas', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'].slice(0, n).map(x => ({ id: x.toLowerCase(), name: x, employment_type, position: 'Barista' }))
const hoursAll = (open: string, close: string, closed: number[] = []): HoursRow[] =>
  [0, 1, 2, 3, 4, 5, 6].map(d => closed.includes(d) ? { day_of_week: d, open_time: null, close_time: null, is_closed: true } : { day_of_week: d, open_time: open, close_time: close, is_closed: false })
let n = 0
const base = (over: Partial<ScheduleInput> = {}): ScheduleInput => ({
  weekStart: '2027-02-01', timezone: MEL, state: 'VIC', awards: ['restaurant'], staff: team(4), hours: hoursAll('09:00', '17:00', [0]),
  unavailable: [], leave: [], sales: { byDowHour: {}, tradedDays: {} }, newId: () => 'id-' + ++n, ...over,
})
type R = ReturnType<typeof scheduleWeek>
const on = (r: R, date: string, at: string) => r.shifts.filter(s => s.start_time.slice(0, 10) === date && s.start_time.slice(11, 16) <= at && s.end_time.slice(11, 16) > at)

/** Every rule, on every shift. */
function expectLegal(r: R, tz: string, restHours: number) {
  const by = new Map<string, R['shifts']>()
  for (const s of r.shifts) {
    const site = (Date.parse(s.end_time + 'Z') - Date.parse(s.start_time + 'Z')) / 3_600_000
    expect(site).toBeGreaterThan(0)
    expect(site).toBeLessThanOrEqual(10)
    expect(s.break_minutes).toBe(site > 5 ? 30 : 0)
    expect(s.hours).toBeCloseTo(site - s.break_minutes / 60, 2)
    expect(s.start_time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00$/)
    by.set(s.staff_member_id, [...(by.get(s.staff_member_id) ?? []), s])
  }
  for (const list of by.values()) {
    let worked = 0
    for (const s of list) worked += s.hours
    expect(worked).toBeLessThanOrEqual(38)
    expect(new Set(list.map(s => s.start_time.slice(0, 10))).size).toBe(list.length)
    expect(list.length).toBeLessThanOrEqual(6)
    for (let i = 1; i < list.length; i++) {
      const rest = (shiftInstant(list[i].start_time, tz).getTime() - shiftInstant(list[i - 1].end_time, tz).getTime()) / 3_600_000
      expect(rest).toBeGreaterThanOrEqual(restHours)
    }
  }
}

describe('no recent sales: opening hours only', () => {
  it('covers every open day with two people, spreads hours evenly, and says what it is based on', () => {
    const r = scheduleWeek(base())
    expect(r.basis).toBe('opening_hours')
    expect(r.reasoning).toContain('based on your opening hours only')
    for (const d of weekDatesFrom('2027-02-01').slice(0, 6)) for (const t of ['09:00', '12:00', '16:45']) expect(on(r, d, t)).toHaveLength(2)
    expect(r.days[6].status).toBe('closed')
    expect(r.days.every(d => d.predicted_revenue === null)).toBe(true)
    const hours = new Map<string, number>()
    for (const s of r.shifts) hours.set(s.staff_member_id, (hours.get(s.staff_member_id) ?? 0) + s.hours)
    expect([...hours.values()]).toEqual([22.5, 22.5, 22.5, 22.5])
    expect(r.gaps).toEqual([])
    expectLegal(r, MEL, 10)
  })
  it('a weekday with no hours and no sales is empty and named, never given made-up hours', () => {
    const r = scheduleWeek(base({ hours: hoursAll('09:00', '17:00').filter(h => h.day_of_week !== 3) }))
    expect(r.days[2].status).toBe('unknown_hours')
    expect(r.warnings.join(' ')).toContain('No opening hours are saved for Wednesday')
  })
})

describe('sales decide how many', () => {
  const sales = { byDowHour: { 5: { 9: 100, 11: 100, 12: 580, 13: 400, 16: 50 } }, tradedDays: { 5: 4 } }
  it('puts four people on the $580 hour and two on the quiet ones', () => {
    const r = scheduleWeek(base({ staff: team(6), sales }))
    expect(r.basis).toBe('sales')
    expect(on(r, '2027-02-05', '12:30')).toHaveLength(4)
    expect(on(r, '2027-02-05', '09:15')).toHaveLength(2)
    expect(r.days[4].predicted_revenue).toBe(1230)
    expect(r.reasoning).toContain('too few recent sales')
    expectLegal(r, MEL, 10)
  })
  it('one trading day is not a pattern', () => {
    const r = scheduleWeek(base({ sales: { ...sales, tradedDays: { 5: 1 } } }))
    expect(r.basis).toBe('opening_hours')
    expect(r.days[4].predicted_revenue).toBeNull()
  })
  it('the forecast scales real sales and never creates demand from nothing', () => {
    const forecast = [{ date: '2027-02-05', predicted_revenue: 2460 }, { date: '2027-02-02', predicted_revenue: 90000 }]
    const r = scheduleWeek(base({ staff: team(8), sales, forecast }))
    expect(r.days[4].predicted_revenue).toBe(2460)
    expect(on(r, '2027-02-05', '12:30').length).toBeGreaterThan(4)
    expect(on(r, '2027-02-02', '12:30')).toHaveLength(2)
    expect(r.days[1].predicted_revenue).toBeNull()
  })
  it('buckets a sale on the venue clock, in Melbourne and in Perth', () => {
    const sale = [{ created_at: '2027-02-04T22:30:00Z', total_amount: 40 }] // Fri 9:30 Melbourne, Fri 6:30 Perth
    expect(salesPattern(sale, MEL).byDowHour).toEqual({ 5: { 9: 40 } })
    expect(salesPattern(sale, PER).byDowHour).toEqual({ 5: { 6: 40 } })
    const late = [{ created_at: '2027-02-05T14:30:00Z', total_amount: 40 }] // Sat 1:30 Melbourne, Fri 22:30 Perth
    expect(Object.keys(salesPattern(late, MEL).byDowHour)).toEqual(['6'])
    expect(Object.keys(salesPattern(late, PER).byDowHour)).toEqual(['5'])
  })
  it('averages over days that traded, and leaves public holidays out', () => {
    const rows = ['2027-01-29', '2027-02-05'].map(d => ({ created_at: d + 'T01:00:00Z', total_amount: 100 }))
    expect(salesPattern(rows, MEL)).toEqual({ byDowHour: { 5: { 12: 100 } }, tradedDays: { 5: 2 } })
    expect(salesPattern(rows, MEL, d => d === '2027-01-29').tradedDays).toEqual({ 5: 1 })
  })
})

describe('people', () => {
  it('approved leave and unavailability are never rostered over; pending leave is flagged', () => {
    const r = scheduleWeek(base({
      leave: [{ staff_id: 'ana', start_date: '2027-02-02', end_date: '2027-02-04', leave_type: 'annual', status: 'approved' },
        { staff_id: 'cas', start_date: '2027-02-01', end_date: '2027-02-06', leave_type: 'annual', status: 'pending' }],
      unavailable: [{ staff_member_id: 'ben', day_of_week: 1, specific_date: null, unavailable_from: '12:00:00', unavailable_until: '15:00:00' },
        { staff_member_id: 'dee', day_of_week: null, specific_date: '2027-02-03', unavailable_from: null, unavailable_until: null }],
    }))
    expect(r.shifts.some(s => s.staff_member_id === 'ana' && s.start_time >= '2027-02-02' && s.start_time < '2027-02-05')).toBe(false)
    expect(r.shifts.some(s => s.staff_member_id === 'dee' && s.start_time.startsWith('2027-02-03'))).toBe(false)
    for (const s of r.shifts.filter(x => x.staff_member_id === 'ben' && x.start_time.startsWith('2027-02-01'))) {
      expect(s.end_time.slice(11, 16) <= '12:00' || s.start_time.slice(11, 16) >= '15:00').toBe(true)
    }
    expect(r.warnings.join(' ')).toMatch(/Cas has asked for leave on .* and is rostered then, because nobody else could do it/)   // TEAM-7: names the day, and why; others are now tried first
    expectLegal(r, MEL, 10)
  })
  it('a day nobody can work is said, with the reason, and not filled', () => {
    const leave = team(4).map(p => ({ staff_id: p.id, start_date: '2027-02-03', end_date: '2027-02-03', leave_type: 'annual', status: 'approved' }))
    const r = scheduleWeek(base({ leave }))
    expect(r.shifts.filter(s => s.start_time.startsWith('2027-02-03'))).toEqual([])
    expect(r.gaps).toMatchObject([{ date: '2027-02-03', from: '09:00', to: '17:00', short_by: 2, nobody: true }])
    expect(r.gaps[0].why).toBe('2 people needed to keep at least 2 on, 2 short. Ana, Ben, Cas and Dee: on approved leave.')   // TEAM-5 — every gap says why
    expect(r.warnings).toContain('Wed 3 Feb: nobody can cover 09:00–17:00 within the work rules (Ana, Ben, Cas and Dee on approved leave).')
  })
  it('a short team is spread one per day before anyone doubles up', () => {
    const r = scheduleWeek(base({ staff: team(2) }))
    for (const d of weekDatesFrom('2027-02-01').slice(0, 6)) expect(on(r, d, '12:00').length).toBeGreaterThanOrEqual(1)
    expect(r.gaps.length).toBeGreaterThan(0)
    expectLegal(r, MEL, 10)
  })
  it('one person cannot run seven 14-hour days: the rest is reported, not rostered', () => {
    const r = scheduleWeek(base({ staff: team(1), hours: hoursAll('07:00', '21:00'), minCover: 1 }))
    expect(r.gaps.some(g => g.nobody)).toBe(true)
    expect(r.total_hours).toBeLessThanOrEqual(38)
    expectLegal(r, MEL, 10)
  })
  it('a hand-added shift counts as cover and is not doubled; last Sunday\'s close still needs its rest', () => {
    const booked = [
      { staff_member_id: 'ana', start_time: '2027-02-02T09:00:00', end_time: '2027-02-02T17:00:00', break_minutes: 30 },
      { staff_member_id: 'ben', start_time: '2027-01-31T17:00:00', end_time: '2027-01-31T23:30:00' },
    ]
    const r = scheduleWeek(base({ booked }))
    expect(r.shifts.filter(s => s.start_time.startsWith('2027-02-02'))).toHaveLength(1)
    expect(r.shifts.some(s => s.staff_member_id === 'ana' && s.start_time.startsWith('2027-02-02'))).toBe(false)
    expect(r.shifts.some(s => s.staff_member_id === 'ben' && s.start_time.startsWith('2027-02-01'))).toBe(false)
  })
  it('a staffing rule raises the cover and prefers the role it names', () => {
    const staff = team(5).map((p, i) => (i === 4 ? { ...p, position: 'Chef' } : p))
    const r = scheduleWeek(base({ staff, rules: [{ day_of_week: 2, hour_of_day: 12, min_staff: 3, required_role: 'chef' }] }))
    expect(on(r, '2027-02-02', '12:15')).toHaveLength(3)
    expect(on(r, '2027-02-02', '12:15').some(s => s.role === 'Chef')).toBe(true)
  })
  it('days already over are left alone', () => {
    const r = scheduleWeek(base({ fromDate: '2027-02-04' }))
    expect(r.shifts.every(s => s.start_time >= '2027-02-04')).toBe(true)
    expect(r.days.slice(0, 3).map(d => d.status)).toEqual(['past', 'past', 'past'])
  })
})

describe('Christmas week 2026', () => {
  const week = (state: 'VIC' | 'WA', timezone: string, over: Partial<ScheduleInput> = {}) =>
    scheduleWeek(base({ weekStart: '2026-12-21', state, timezone, hours: hoursAll('09:00', '17:00'), ...over }))
  it('leaves Christmas and Boxing Day empty and asks, in both states', () => {
    for (const r of [week('VIC', MEL), week('WA', PER)]) {
      expect(r.holidays.filter(h => h.date <= '2026-12-26').map(h => [h.date, h.rostered])).toEqual([['2026-12-25', false], ['2026-12-26', false]])
      expect(r.shifts.some(s => ['2026-12-25', '2026-12-26'].includes(s.start_time.slice(0, 10)))).toBe(false)
      expect(r.warnings.join(' ')).toContain("Fri 25 Dec is Christmas Day. I left it empty because I don't know if you're opening.")
    }
  })
  it('rosters Boxing Day once the owner says it is open, and says staff can refuse', () => {
    const r = week('VIC', MEL, { openHolidays: ['2026-12-26'] })
    expect(on(r, '2026-12-26', '12:00')).toHaveLength(2)
    expect(r.shifts.some(s => s.start_time.startsWith('2026-12-25'))).toBe(false)
    expect(r.warnings.join(' ')).toContain('staff can reasonably refuse')
  })
})

describe('daylight saving is measured in real hours', () => {
  // Melbourne clocks go forward at 2 am on Sun 4 Oct 2026: 21:00 Sat → 07:00 Sun is 9 real hours, not 10.
  const long = { weekStart: '2026-09-28', hours: hoursAll('07:00', '21:00', [1, 2, 3, 4, 5]), minCover: 1, awards: ['restaurant'] as ScheduleInput['awards'] }
  it('Melbourne: the Saturday closer cannot open on Sunday; Perth has no change, so they can', () => {
    const booked = [{ staff_member_id: 'ana', start_time: '2026-10-03T13:00:00', end_time: '2026-10-03T21:00:00' }]
    const mel = scheduleWeek(base({ ...long, booked, staff: team(1) }))
    const per = scheduleWeek(base({ ...long, booked, staff: team(1), timezone: PER, state: 'WA' }))
    const sunday = (r: R) => r.shifts.filter(s => s.start_time.startsWith('2026-10-04')).map(s => s.start_time.slice(11, 16))
    expect(sunday(per)).toEqual(['07:00'])
    expect(sunday(mel)[0] >= '08:00').toBe(true)
  })
  it('shifts on the change-over day keep their clock times', () => {
    const r = scheduleWeek(base({ weekStart: '2026-09-28', hours: hoursAll('09:00', '17:00') }))
    expect(r.shifts.filter(s => s.start_time.startsWith('2026-10-04')).every(s => s.start_time.endsWith('09:00:00') && s.end_time.endsWith('17:00:00'))).toBe(true)
    expect(shiftInstant('2026-10-04T09:30:00', MEL).toISOString()).toBe('2026-10-03T22:30:00.000Z')
  })
})

it('the same input always gives the same roster', () => {
  const strip = (r: R) => r.shifts.map(({ id: _id, ...s }) => s)
  expect(strip(scheduleWeek(base()))).toEqual(strip(scheduleWeek(base({ staff: team(4).reverse() }))))
})

it('any mix of hours, team size and leave stays inside the rules', () => {
  let seed = 7
  const rnd = (k: number) => (seed = (seed * 48271) % 2147483647) % k
  for (let i = 0; i < 150; i++) {
    const open = 6 + rnd(5), close = open + 3 + rnd(12)
    const hh = (h: number) => String(Math.min(h, 23)).padStart(2, '0') + ':' + ['00', '15', '30'][rnd(3)]
    const sales = { byDowHour: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, Object.fromEntries(Array.from({ length: 14 }, (_, h) => [h + 7, rnd(900)]))])), tradedDays: { 1: 4, 3: 2, 5: 4, 6: 3 } }
    const staff = team(1 + rnd(8), ['casual', 'part_time', 'full_time'][rnd(3)])
    const r = scheduleWeek(base({
      staff, sales, hours: hoursAll(hh(open), hh(close), [rnd(7)]), minCover: 1 + rnd(3), awards: rnd(2) ? ['retail'] : ['restaurant'],
      unavailable: staff.slice(0, rnd(3)).map(p => ({ staff_member_id: p.id, day_of_week: rnd(7), specific_date: null, unavailable_from: '12:00', unavailable_until: '16:00' })),
    }))
    expectLegal(r, MEL, 10)
    for (const d of r.days) for (const s of r.shifts.filter(x => x.start_time.startsWith(d.date))) {
      expect(s.start_time.slice(11, 16) >= d.open! && s.end_time.slice(11, 16) <= d.close!).toBe(true)
    }
  }
})

/**
 * TEAM-2 — hours wanted, and what each hour needs. MUTATION CHECKS: drop `past` from the ordering; drop `owed`; drop the `needs` push.
 */
describe('hours wanted are a preference', () => {
  const w = (min: number | null, max: number | null, shifts: number | null = null) => ({ min, max, shifts })
  const hours = (r: R, id: string) => r.shifts.filter(s => s.staff_member_id === id).reduce((t, s) => t + s.hours, 0)
  it('nobody has said: the week is exactly as it was', () => {
    const strip = (r: R) => r.shifts.map(({ id: _i, ...s }) => s)
    expect(strip(scheduleWeek(base({ staff: team(5).map(p => ({ ...p, wants: null })) })))).toEqual(strip(scheduleWeek(base({ staff: team(5) }))))
  })
  it('someone who wants few hours stays under them while others can cover', () => {
    const r = scheduleWeek(base({ staff: team(5).map(p => (p.id === 'ana' ? { ...p, wants: w(null, 12) } : p)) }))
    expect(hours(r, 'ana')).toBeLessThanOrEqual(12); expectLegal(r, MEL, 10)
    expect(hours(scheduleWeek(base({ staff: team(5) })), 'ana')).toBeGreaterThan(12)
  })
  it.each(['lowest_cost', 'past_pattern'] as const)('with "%s" chosen, it decides between people who are otherwise level', kind => {
    // `eli` is last by name, so only the wish can put him first.
    const cents = Object.fromEntries(team(5).map(p => [p.id, 3000])), week = (eli: object) => scheduleWeek(base({ priority: { kind, hourCents: cents, worked: {} }, staff: team(5).map(p => (p.id === 'eli' ? { ...p, ...eli } : p)) }))
    expect(hours(week({}), 'eli')).toBeLessThan(30); expect(hours(week({ wants: w(30, 38) }), 'eli')).toBeGreaterThanOrEqual(30)
  })
  it('someone who wants more is filled up first', () => {
    const r = scheduleWeek(base({ staff: team(5).map(p => (p.id === 'eli' ? { ...p, wants: w(30, 38) } : p)) }))
    expect(hours(r, 'eli')).toBeGreaterThanOrEqual(30); expectLegal(r, MEL, 10)
  })
  it('cover still comes first, and it says so', () => {
    const r = scheduleWeek(base({ staff: team(2).map(p => ({ ...p, wants: w(null, 8) })) }))
    expect(hours(r, 'ana')).toBeGreaterThan(8); expect(r.reasoning + JSON.stringify(r)).toMatch(/more than the 8 they want/)
  })
  it('every open hour says how many it needs and why; a closed day says nothing', () => {
    const r = scheduleWeek(base())
    expect(r.days[0].needs?.map(n => n.hour)).toEqual([9, 10, 11, 12, 13, 14, 15, 16]); expect(r.days[0].needs?.every(n => n.people === 2 && n.why === 'minimum')).toBe(true)
    expect(r.days[6].needs).toBeUndefined()
  })
})
