import { describe, it, expect } from 'vitest'
import { awayWord, between, cantWork, clock, fixesFor, hourCells, hoursShown, landing, move, onIn, paidHours, retime, shiftFor, shortStretches, timesOf, weekHours, type DayNeed, type LineCheck, type LineShift } from './dayline'
import { checkWants, hoursAgainst, readWants, settled, wantsWords } from './hours-wanted'

/** TEAM-2 — Day line's own sums and words. Times are the venue's wall clock, so nothing here depends on the server's zone. */
const D = '2027-02-03'   // a Wednesday
const sh = (id: string, who: string, from: string, to: string, brk = 0, day = D, more: Partial<LineShift> = {}): LineShift => ({ id, staff_member_id: who, start_time: `${day}T${from}:00`, end_time: `${day}T${to}:00`, break_minutes: brk, ...more })
const need = (hours: Array<[number, number]>): DayNeed => ({ date: D, closed: null, why: null, hours: hours.map(([hour, people]) => ({ hour, people, role: null })) })
const chk = (o: Partial<LineCheck> = {}): LineCheck => ({ near: [], leave: [], unavailable: [], rest_hours: 10, max_week_hours: undefined, ...o } as LineCheck)
const mia = { first: 'Mia', wants: null }

describe('times are written the way people say them', () => {
  it('says am and pm once when both ends share it', () => {
    expect([between(720, 840), between(660, 840), between(540, 690), between(1320, 1440)]).toEqual(['12 to 2 pm', '11 am to 2 pm', '9 to 11:30 am', '10 pm to midnight'])
    expect([clock(0), clock(720), clock(810)]).toEqual(['midnight', '12 pm', '1:30 pm'])
  })
  it('a shift past midnight reads to the next morning', () => { expect(timesOf({ start_time: `${D}T18:00:00`, end_time: '2027-02-04T01:00:00' })).toBe('6 pm to 1 am') })
})

describe('an absence is never explained on the roster', () => {
  it('the owner reads sick, everybody else reads leave, and no other kind is ever named', () => {
    expect([awayWord('sick', true), awayWord('personal', true), awayWord('sick', false), awayWord('personal', false)]).toEqual(['Away sick', 'Away sick', 'On leave', 'On leave'])
    for (const k of ['annual', 'parental', 'compassionate', 'other', 'workers_comp', 'workers compensation', 'family_violence', null, undefined]) for (const o of [true, false]) expect(awayWord(k, o)).toBe('On leave')
  })
})

describe('people on against people needed', () => {
  it('counts the fewest on in any quarter, one person once, and a break is not leaving', () => {
    expect(onIn(D, 12, [sh('1', 'a', '09:00', '12:30'), sh('2', 'b', '12:00', '15:00', 30)])).toBe(1)
    expect(onIn(D, 12, [sh('1', 'a', '09:00', '13:00'), sh('2', 'a', '12:00', '15:00')])).toBe(1)
    expect(onIn('2027-02-04', 0, [{ ...sh('1', 'a', '18:00', '18:00'), end_time: '2027-02-04T01:00:00' }])).toBe(1)
  })
  it('joins short hours that sit together and are short by the same number', () => {
    const c = hourCells(D, 9, 16, [sh('1', 'a', '09:00', '16:00')], need([[9, 1], [10, 1], [11, 1], [12, 2], [13, 2], [14, 3], [15, 1]]))
    expect(shortStretches(c).map(s => s.words)).toEqual(['1 short, 12 to 2 pm', '2 short, 2 to 3 pm'])
  })
  it('a day whose need is unknown is not short and not fine: it has no number', () => {
    const c = hourCells(D, 9, 11, [], { date: D, hours: null, closed: null, why: null })
    expect(c.map(x => x.need)).toEqual([null, null]); expect(shortStretches(c)).toEqual([])
  })
  it('draws the open hours and every shift with an hour each side', () => {
    expect(hoursShown([D], [sh('1', 'a', '06:15', '10:00')], [need([[8, 1], [16, 1]])])).toEqual({ from: 5, to: 18 })
    expect(hoursShown([D], [sh('1', 'a', '18:00', '23:30')], [])).toEqual({ from: 17, to: 24 })
    expect(hoursShown([D], [], [])).toEqual({ from: 7, to: 19 })
  })
  it('a shift for a short stretch is at least what the award pays for, inside opening hours', () => {
    expect(shiftFor(720, 780, 3, 420, 960)).toEqual({ from: 720, to: 900 })
    expect(shiftFor(900, 960, 3, 420, 960)).toEqual({ from: 780, to: 960 })
    expect(shiftFor(720, 960, 3, 420, 960)).toEqual({ from: 720, to: 960 })
    expect(shiftFor(720, 780, null, 420, 960)).toEqual({ from: 720, to: 780 })
  })
})

describe('moving a shift', () => {
  const s = { ...sh('1', 'a', '09:00', '15:00', 30, D, { break_at: '12:00' }), hours: 5.5, notes: 'keep me' }
  it('moves both ends and the break, keeps everything else, and leaves the original alone', () => {
    expect(move(s, 'later')).toMatchObject({ start_time: `${D}T09:15:00`, end_time: `${D}T15:15:00`, break_at: '12:15', hours: 5.5, notes: 'keep me' })
    expect(move(s, 'longer')).toMatchObject({ start_time: `${D}T09:00:00`, end_time: `${D}T15:15:00`, break_at: '12:00', hours: 5.75 })
    expect(move(s, 'day_after')).toMatchObject({ start_time: '2027-02-04T09:00:00', end_time: '2027-02-04T15:00:00' })
    expect(s.start_time).toBe(`${D}T09:00:00`)
  })
  it('a break that no longer fits loses its time, not its minutes', () => { expect(retime(s, `${D}T09:00:00`, `${D}T12:15:00`)).toMatchObject({ break_at: null, break_minutes: 30 }) })
  it('never shrinks under an hour', () => { const one = sh('1', 'a', '09:00', '10:00'); expect(move(one, 'shorter')).toBe(one) })
})

describe('what is wrong with where it lands', () => {
  it('rest, a clash and leave come from the one who-is-free check; its own old place does not count against it', () => {
    const night = sh('n', 'a', '15:00', '23:00', 0, '2027-02-02'), s = sh('1', 'a', '07:00', '12:00')
    expect(landing(s, [night, s], chk(), mia)[0]).toMatch(/^Mia /)
    expect(landing(s, [night, s], chk(), mia)[0]).toMatch(/hours off/)
    expect(landing(s, [sh('2', 'a', '11:00', '13:00'), s], chk(), mia)).toHaveLength(1)
    expect(landing(s, [s], chk({ leave: [{ staff_id: 'a', start_date: D, end_date: D, status: 'approved' }] as never }), mia)[0]).toMatch(/leave/)
    expect(landing(s, [s], chk(), mia)).toEqual([])
  })
  it('counts the shifts at another site, over the 38 hours and over what they want', () => {
    const near = ['2027-02-01', '2027-02-02', '2027-02-04', '2027-02-05'].map((d, i) => ({ ...sh('x' + i, 'a', '09:00', '17:30', 30, d) }))
    const s = sh('1', 'a', '09:00', '16:00')
    expect(landing(s, [s], chk({ near }), mia)).toEqual(['Mia would be on 39 hours that week. Over 38 is overtime.'])
    expect(landing(s, [s], chk({ near: near.slice(0, 2) }), { first: 'Mia', wants: { min: null, max: 20, shifts: null, at: '' } })).toEqual(['Mia would be on 23 hours, more than the 20 they want.'])
  })
  it('a week is Monday to Sunday', () => { expect(weekHours('a', D, [sh('1', 'a', '09:00', '12:00', 0, '2027-01-31'), sh('2', 'a', '09:00', '12:00', 0, '2027-02-07'), sh('3', 'a', '09:00', '12:00', 0, '2027-02-08')])).toBe(3) })
})

describe('what would put it right', () => {
  it('short rest starts the shift when the rest is up, on a quarter hour', () => {
    const night = sh('n', 'a', '15:00', '22:10', 0, '2027-02-02'), s = sh('1', 'a', '07:00', '14:00')
    expect(fixesFor('rest', s, [night, s], { rest_hours: 10, shortest_hours: 3 })[0]).toEqual({ label: 'Start at 8:15 am instead', to: 'retime', start: `${D}T08:15:00`, end: `${D}T14:00:00` })
    expect(fixesFor('rest', sh('1', 'a', '07:00', '09:00'), [night], { rest_hours: 10, shortest_hours: 3 }).map(f => f.to)).toEqual(['give'])
  })
  it('a missing break, a shift too short, and a kind with no safe answer', () => {
    expect(fixesFor('meal_break', sh('1', 'a', '09:00', '16:00'), [], { shortest_hours: 3 })).toEqual([{ label: 'Make the break 30 minutes', to: 'break', minutes: 30 }])
    const f = fixesFor('min_shift', sh('1', 'a', '09:00', '10:00'), [], { shortest_hours: 3 })[0]
    expect(f).toMatchObject({ to: 'retime', end: `${D}T12:00:00` })
    expect(fixesFor('short_notice', sh('1', 'a', '09:00', '10:00'), [], { shortest_hours: 3 })).toEqual([])
  })
  it("reads the parts of a day someone can't work", () => {
    const rows = [{ staff_member_id: 'a', day_of_week: 3, specific_date: null, unavailable_from: '15:00:00', unavailable_until: '23:59:00' }] as never
    expect(cantWork(rows, 'a', D)).toEqual([{ from: 900, to: 1440 }]); expect(cantWork(rows, 'a', '2027-02-04')).toEqual([]); expect(cantWork(rows, 'b', D)).toEqual([])
  })
  it('paid hours leave the break out', () => { expect(paidHours(sh('1', 'a', '09:00', '15:06', 30))).toBe(5.6) })
})

describe('hours wanted', () => {
  const ok = (r: ReturnType<typeof checkWants>) => ('wants' in r ? r.wants : r.error)
  it('nothing said is not said, never nought', () => {
    expect(readWants(null)).toEqual({ person: null, owner: null }); expect(readWants({ wants: { person: { min: 0, max: 'x' } } }).person).toBeNull()
    expect(wantsWords(null)).toBe('not said'); expect(hoursAgainst(14, null)).toBe('14 h, wanted: not said')
  })
  it('reads as "14 of 21 to 29 h"', () => {
    expect(hoursAgainst(14, { min: 21, max: 29, shifts: 4, at: '' })).toBe('14 of 21 to 29 h')
    expect(wantsWords({ min: 21, max: 29, shifts: 4, at: '' })).toBe('21 to 29 h, about 4 shifts'); expect(wantsWords({ min: null, max: 20, shifts: 1, at: '' })).toBe('up to 20 h, about 1 shift')
  })
  it("the owner's answer is the one used, and theirs is kept beside it", () => { const p = readWants({ wants: { person: { min: 30, at: '' }, owner: { max: 20, at: '' } } }); expect(settled(p)?.max).toBe(20); expect(p.person?.min).toBe(30) })
  it('refuses a range that cannot be, and empties take it back', () => {
    expect(ok(checkWants({ min: 30, max: 20 }, 'now'))).toMatch(/more than the least/); expect(ok(checkWants({ min: 90 }, 'now'))).toMatch(/1 to 60/); expect(ok(checkWants({ shifts: 8 }, 'now'))).toMatch(/1 to 7/)
    expect(ok(checkWants({ min: '', max: '', shifts: '' }, 'now'))).toBeNull(); expect(ok(checkWants({ min: '21', max: '29', shifts: '4' }, 'now'))).toEqual({ min: 21, max: 29, shifts: 4, at: 'now' })
  })
})
