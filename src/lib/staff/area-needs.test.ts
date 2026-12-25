import { beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * TEAM-7 round 3 — what one area needs, before and after docs/aria/ddl-pack/27_area_needs.sql, and which papers keep somebody off a roster.
 * The pretend database refuses a column that is not in its list, as the live one does, so "before" is the live table as it is today.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
import { COLUMNS, reset, rowsOf, state } from './team3-fake-db'
import { loadCoverHours, readStaffingRules, saveCover, toRules } from './cover-rules'
import { areaNeed } from './dayline'
import { checkRoster } from './roster-check'
import { stopped } from './roster-check-load'
import { scheduleWeek, type ScheduleInput } from './scheduler'
import { usualNights } from './usual-nights'
import { keepsOff, paperKind } from './work-papers'

// ddl-pack/27 went to production on 26 Dec 2026, so the list has area_id. WAS is the table before it: the code still answers for both.
const WAS = COLUMNS.pos_staffing_rules.filter(c => c !== 'area_id'), apply = () => { COLUMNS.pos_staffing_rules = [...WAS, 'area_id'] }
beforeEach(() => { COLUMNS.pos_staffing_rules = [...WAS]; reset({ pos_staffing_rules: [] }) })
const rule = (min: number, from = 9, to = 11) => ({ days: [1], from, to, min, role: null })
describe('people needed by area, on file', () => {
  it('until the column is there: whole-shop rules work as today, and an area rule is refused, never kept as a shop rule', async () => {
    await saveCover('b1', 'o1', [rule(3)]); expect(toRules(await loadCoverHours('b1', 'o1'))).toEqual([rule(3)]); expect((await readStaffingRules('b1')).by_area).toBe(false)
    await expect(saveCover('b1', 'o1', [rule(2)], 'bakery')).rejects.toThrow('cannot be kept yet'); expect(rowsOf('pos_staffing_rules')).toHaveLength(2)
  })
  it('once it is there: the shop and each area keep their own, and changing one never changes another', async () => {
    apply(); await saveCover('b1', 'o1', [rule(5)]); await saveCover('b1', 'o1', [rule(2)], 'bakery'); await saveCover('b1', 'o1', [rule(1)], 'deli')
    expect(toRules(await loadCoverHours('b1', 'o1'))).toEqual([rule(5)]); await saveCover('b1', 'o1', []); await saveCover('b1', 'o1', [rule(4)], 'deli')
    const r = await readStaffingRules('b1'); expect(r.by_area).toBe(true); expect(['bakery', 'deli'].map(a => toRules(r.rows.filter(x => x.area_id === a)))).toEqual([[rule(2)], [rule(4)]]); expect(toRules(await loadCoverHours('b1', 'o1'))).toEqual([])
  })
  it('a read that fails for any other reason is a failure, not "no rules"', async () => { state.fail = t => (t === 'pos_staffing_rules' ? 'timeout' : null); await expect(readStaffingRules('b1')).rejects.toThrow('timeout'); expect(state.log.filter(l => l.table === 'pos_staffing_rules')).toHaveLength(1) })
})
const WEEK = '2027-02-01', names = ['ana', 'ben', 'cas', 'dee', 'eve', 'fay']
const plan = (x: Partial<ScheduleInput> = {}) => { let n = 0; return scheduleWeek({ weekStart: WEEK, timezone: 'Australia/Melbourne', state: 'VIC', awards: ['retail'], staff: names.map(i => ({ id: i, name: i })), hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, open_time: '09:00:00', close_time: '15:00:00', is_closed: d !== 1 })) as never, unavailable: [], leave: [], sales: { byDowHour: {}, tradedDays: {} }, newId: () => 's' + n++, minCover: 1, ...x }) }
const areaRules = (id: string, min: number, from = 9, to = 15) => Array.from({ length: to - from }, (_, i) => ({ day_of_week: 1, hour_of_day: from + i, min_staff: min, area_id: id })), areas = [{ id: 'bakery', name: 'Bakery' }, { id: 'deli', name: 'Deli' }]
describe('the build, area by area', () => {
  // This used to say that with no area rules no shift is given an area. That is what emptied the Area column on every built week, so it was the test that was wrong.
  it('with no area rules everyone is in their usual area, nobody’s is guessed, and nothing is said to be needed there', () => {
    const r = plan({ minCover: 2, staff: names.slice(0, 2).map(i => ({ id: i, name: i })), areas, usualArea: { ana: 'deli' } }), of = (id: string) => r.shifts.find(s => s.staff_member_id === id)!
    expect(of('ana')).toMatchObject({ area_id: 'deli', area_name: 'Deli' }); expect(of('ben')).toMatchObject({ area_id: null, area_name: null }); expect(r.days[0].areas).toBeUndefined()
  })
  it('the shop needs at least what its areas need between them; people go where they are needed, their usual area first', () => {
    const r = plan({ rules: [...areaRules('bakery', 1), ...areaRules('deli', 2)], areas, usualArea: { ana: 'deli', ben: 'bakery', cas: 'deli' } }), by = (a: string) => r.shifts.filter(s => s.area_id === a)
    expect(r.days[0].needs!.every(n => n.people === 3)).toBe(true); expect(by('bakery').map(s => s.staff_member_id)).toEqual(['ben']); expect(by('deli')).toHaveLength(2); expect(by('deli')[0].area_name).toBe('Deli'); expect(r.openings).toEqual([])
  })
  it('an area’s rule is not a rule for the whole shop', () => { const r = plan({ rules: [...areaRules('bakery', 2, 9, 10), { day_of_week: 1, hour_of_day: 12, min_staff: 3 }], areas }), at = (h: number) => r.days[0].needs!.find(n => n.hour === h)!.people; expect([at(9), at(10), at(12)]).toEqual([2, 1, 3]) })
  it('what an area is short becomes an open shift for that area, and is not opened again for the shop', () => {
    const r = plan({ staff: names.slice(0, 2).map(i => ({ id: i, name: i })), rules: [...areaRules('bakery', 1), ...areaRules('deli', 2)], areas, usualArea: { ana: 'deli', ben: 'bakery' } })
    expect(r.openings).toEqual([{ date: WEEK, start: '09:00', end: '15:00', break_minutes: 30, area_id: 'deli' }])
  })
  it('an open shift already up is not opened twice', () => {
    const one = { staff: [{ id: 'ana', name: 'ana' }], minCover: 2 }; expect(plan(one).openings).toHaveLength(1); expect(plan({ ...one, openNow: [{ start_time: WEEK + 'T09:00:00', end_time: WEEK + 'T15:00:00' }] }).openings).toEqual([])
  })
  it('an area with no rule of its own is unknown, not nought', () => {
    const n = { date: WEEK, hours: [], closed: null, why: null, areas: [{ area_id: 'deli', hour: 9, people: 2 }] }; expect([areaNeed(n, 'deli', 9), areaNeed(n, 'deli', 10), areaNeed(n, 'bakery', 9), areaNeed(undefined, 'deli', 9)]).toEqual([2, 0, null, null])
  })
})
describe('leave asked for and not yet answered', () => {
  const ask = (id: string) => ({ staff_id: id, start_date: WEEK, end_date: WEEK, leave_type: 'annual', status: 'pending' }), two = names.slice(0, 2).map(i => ({ id: i, name: i }))
  it('other people go first', () => { const r = plan({ staff: two, leave: [ask('ana')] as never }); expect(r.shifts.map(s => s.staff_member_id)).toEqual(['ben']); expect(r.warnings.join(' ')).not.toContain('asked for leave') })
  it('even over somebody with fewer agreed hours left, or who usually works that day', () => { const r = plan({ staff: two, leave: [ask('ana')] as never, steady: { contract: { ana: 5 } }, noticed: [{ kind: 'prefer', staff: 'ana', dow: 1 }] }); expect(r.shifts.map(s => s.staff_member_id)).toEqual(['ben']) })
  it('with a day each to give, the one who has not asked gets that day', () => {
    const r = plan({ staff: two, hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, open_time: '09:00:00', close_time: '15:00:00', is_closed: d !== 1 && d !== 2 })) as never, leave: [ask('ana')] as never, steady: { contract: { ana: 5.5, ben: 5.5 } } })
    expect(r.shifts.map(s => [s.start_time.slice(8, 10), s.staff_member_id])).toEqual([['01', 'ben'], ['02', 'ana']])
  })
  it('if nobody else can, they stay on and it is said, by name and day', () => {
    const r = plan({ staff: two, minCover: 2, leave: [ask('ana')] as never }); expect(r.shifts).toHaveLength(2)
    expect(r.warnings).toContain('ana has asked for leave on Mon 1 Feb and is rostered then, because nobody else could do it. Answer the request first.')
  })
  it('nobody is put on such a day only to make up their agreed hours', () => { const r = plan({ staff: two, booked: [{ staff_member_id: 'ben', start_time: WEEK + 'T09:00:00', end_time: WEEK + 'T15:00:00' }], leave: [ask('ana')] as never, steady: { contract: { ana: 6 } } }); expect(r.shifts).toEqual([]); expect(r.warnings.join(' ')).toContain('Has asked for leave on Mon') })
})
describe('people who work nights', () => {
  const hours = [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, open_time: '09:00:00', close_time: '15:00:00', is_closed: false })), night = { dow: 1, start: 1320, end: 1680, break_minutes: 30 }, day = (d: string) => `2027-01-${d}`
  const past = (id: string, ds: string[], a: string, z: string, over = true) => ds.map(d => ({ staff_member_id: id, start_time: `${day(d)}T${a}:00`, end_time: `${day(over ? String(+d + 1).padStart(2, '0') : d)}T${z}:00`, break_minutes: 30 }))
  it('are known from their own recent weeks: two shifts in three while the shop is shut, and at least three of them', () => {
    // Mondays 4, 11, 18, 25 and Tuesdays 5, 12; one odd Friday.
    const r = usualNights([...past('nia', ['04', '11', '18', '25', '05', '12'], '22:00', '04:00'), ...past('nia', ['06'], '22:00', '04:00') /* one odd Wednesday */, ...past('nia', ['08'], '09:00', '12:00', false), ...past('dan', ['04', '11', '18'], '09:00', '15:00', false), ...past('dan', ['05'], '22:00', '04:00'), ...past('new', ['04', '05'], '22:00', '04:00')], hours as never)
    expect(r).toEqual({ nia: [night, { ...night, dow: 2 }] })
  })
  it('get their own nights, into the next morning, with their own break, and never a day shift even when the day is short', () => {
    const r = plan({ staff: names.slice(0, 1).map(i => ({ id: i, name: i })), hours: hours as never, nights: { ana: [night, { ...night, dow: 3 }] } })
    expect(r.shifts.map(s => [s.start_time, s.end_time, s.break_minutes, s.hours])).toEqual([['2027-02-01T22:00:00', '2027-02-02T04:00:00', 30, 5.5], ['2027-02-03T22:00:00', '2027-02-04T04:00:00', 30, 5.5]]); expect(r.shifts[0].why).toBe('ana usually works 22:00 to 04:00 on Mondays.'); expect(r.openings.length).toBeGreaterThan(5)
  })
  it('short of their agreed hours, they get another night of the same kind', () => { const r = plan({ staff: [{ id: 'ana', name: 'ana' }], hours: hours as never, nights: { ana: [night] }, steady: { contract: { ana: 11 } } }); expect(r.shifts.map(s => s.start_time.slice(11, 16))).toEqual(['22:00', '22:00']) })
  it('their own break is kept, and rest is counted from the morning they finish', () => {
    const one = { staff: [{ id: 'ana', name: 'ana' }], hours: hours as never, nights: { ana: [{ ...night, break_minutes: 45 }] } }
    expect(plan(one).shifts[0]).toMatchObject({ break_minutes: 45, hours: 5.25 })
    // On at 1 pm on Tuesday by the owner's hand: nine hours after 4 am, not thirteen after midnight.
    expect(plan({ ...one, booked: [{ staff_member_id: 'ana', start_time: '2027-02-02T13:00:00', end_time: '2027-02-02T15:00:00' }] }).shifts).toEqual([])
  })
  it('not on leave, and not into a morning they can’t work', () => {
    const one = { staff: [{ id: 'ana', name: 'ana' }], nights: { ana: [night] } }
    expect(plan({ ...one, leave: [{ staff_id: 'ana', start_date: WEEK, end_date: WEEK, leave_type: 'annual', status: 'approved' }] as never }).shifts).toEqual([])
    expect(plan({ ...one, unavailable: [{ staff_member_id: 'ana', day_of_week: 2, specific_date: null, unavailable_from: '00:00:00', unavailable_until: '12:00:00' }] as never }).shifts).toEqual([])
  })
})
describe('agreed hours are a ceiling as well as a floor', () => {
  it('a shop that needs more than the person agreed to leaves the hours open instead', () => {
    const r = plan({ staff: [{ id: 'ana', name: 'ana' }], hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, open_time: '09:00:00', close_time: '15:00:00', is_closed: false })) as never, steady: { contract: { ana: 10 } } }), h = r.shifts.reduce((t, s) => t + s.hours, 0)
    expect(h).toBeGreaterThanOrEqual(8); expect(h).toBeLessThanOrEqual(12); expect(r.openings.length).toBeGreaterThan(3)
  })
  it('between two and three hours short, with no longer day to have, they get one more shortest shift rather than being left short', () => {
    // Monday is a five-hour day and hers. Tuesday Ben already has all of, so nothing is needed there.
    const r = plan({ staff: [{ id: 'ana', name: 'ana' }, { id: 'ben', name: 'ben' }], hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, open_time: '09:00:00', close_time: '14:00:00', is_closed: d !== 1 && d !== 2 })) as never, booked: [{ staff_member_id: 'ben', start_time: '2027-02-02T09:00:00', end_time: '2027-02-02T14:00:00' }], steady: { contract: { ana: 7.7 } } })
    expect(r.shifts.filter(s => s.staff_member_id === 'ana').map(s => s.hours)).toEqual([5, 3])
  })
  it('a day of leave is a fifth of the week already given', () => {
    const r = plan({ staff: [{ id: 'ana', name: 'ana' }], hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, open_time: '09:00:00', close_time: '15:00:00', is_closed: false })) as never, steady: { contract: { ana: 25 } }, leave: [{ staff_id: 'ana', start_date: '2027-02-01', end_date: '2027-02-02', leave_type: 'annual', status: 'approved' }] as never }), h = r.shifts.reduce((t, s) => t + s.hours, 0)
    expect(h).toBeGreaterThanOrEqual(13); expect(h).toBeLessThanOrEqual(17)
  })
})
describe('which papers keep somebody off', () => {
  it.each([['rsa', 'RSA', 'work'], ['first_aid', 'x', 'work'], ['food_safety', 'x', 'work'], ['working_with_children', 'x', 'work'], ['drivers_licence', 'Forklift', 'not_work'], ['other', 'Forklift licence (LF)', 'work'], ['other', "Forklift driver's licence", 'work'], ['other', 'Responsible Service of Alcohol', 'work'], ['training', 'Food handling basics', 'work'],
    ['other', "Driver's licence", 'not_work'], ['other', 'Student visa', 'right_to_work'], ['other', 'Work rights check (VEVO)', 'right_to_work'], ['other', 'Working holiday visa', 'right_to_work'], ['other', 'Right to work', 'right_to_work'], ['other', 'Passport', 'not_work'], ['other', 'Flu vaccination', 'not_work'], ['other', 'Photo ID', 'not_work'], ['other', 'Uniform agreement', 'unknown'], ['training', 'Opening the shop', 'unknown']])('%s, “%s”: %s', (type, name, kind) => {
    expect(paperKind({ type, name })).toBe(kind); expect(keepsOff({ type, name })).toBe(kind === 'work' || kind === 'right_to_work')
  })
  it('on the roster check both are said; only a work certificate is a breach, and only that can stop a publish', () => {
    const one = (blocks: boolean) => checkRoster({ weekStart: WEEK, today: WEEK, awards: ['retail'], published: false, people: [{ id: 'ana', name: 'Ana', employment_type: 'casual', date_of_birth: null, lapsed: [{ name: 'Paper', expiry: '2027-01-01', blocks }] }], shifts: [{ id: 's', staff_member_id: 'ana', start_time: WEEK + 'T09:00:00', end_time: WEEK + 'T13:00:00', break_minutes: 0 }] }).filter(b => b.kind === 'certificate')
    const stop = { block_lapsed: true, block_rest: false, block_over_38: false, block_training: false }
    expect(one(true)).toMatchObject([{ level: 'breach' }]); expect(one(false)).toMatchObject([{ level: 'check', text: expect.stringContaining('ran out on') }]); expect(stopped(one(true), stop)).toHaveLength(1); expect(stopped(one(false), stop)).toHaveLength(0)
  })
})
