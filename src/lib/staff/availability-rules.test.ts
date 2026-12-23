import { describe, expect, it } from 'vitest'
import { checkOneOff, checkRecurring, shiftsHit } from './availability-rules'
import { whyNotFree } from './who-is-free'
import { isUnavailable } from './roster-cover'

/**
 * TEAM-2 — a staff member's "can't work": what may be saved, what it lands on, and that the two places that pick people
 * (find cover / open shifts / swaps, and the scheduler) both refuse someone who has said they can't.
 * MUTATION CHECK: let a finish before the start through; the second test goes red.
 */
describe("can't work, from the phone", () => {
  const today = '2026-12-23'
  it('a one-off needs a real date that has not passed', () => {
    expect(checkOneOff({ specific_date: '2026-12-26' }, today)).toEqual({ ok: true, row: { specific_date: '2026-12-26', unavailable_from: null, unavailable_until: null, reason: null } })
    expect(checkOneOff({ specific_date: '2026-12-22' }, today)).toEqual({ ok: false, error: 'That date has already passed.' })
    expect(checkOneOff({ specific_date: 'tomorrow' }, today).ok).toBe(false)
    expect(checkOneOff({}, today).ok).toBe(false)
  })
  it('times are read as times, and a finish before the start is refused in words', () => {
    expect(checkOneOff({ specific_date: '2026-12-26', unavailable_from: '09:00:00', unavailable_until: '13:00', reason: '  exam  ' }, today)).toEqual({ ok: true, row: { specific_date: '2026-12-26', unavailable_from: '09:00', unavailable_until: '13:00', reason: 'exam' } })
    expect(checkOneOff({ specific_date: '2026-12-26', unavailable_from: '13:00', unavailable_until: '09:00' }, today)).toEqual({ ok: false, error: 'The finish time has to be after the start time. Leave both empty for the whole day.' })
    expect(checkOneOff({ specific_date: '2026-12-26', unavailable_from: '9am' }, today).ok).toBe(false)
  })
  it('a repeating week takes days 0 to 6, each once', () => {
    expect(checkRecurring([{ day_of_week: 1, unavailable_from: '00:00', unavailable_until: '23:59' }, { day_of_week: 3 }])).toEqual({ ok: true, rows: [{ day_of_week: 1, unavailable_from: '00:00', unavailable_until: '23:59', reason: null }, { day_of_week: 3, unavailable_from: null, unavailable_until: null, reason: null }] })
    expect(checkRecurring([{ day_of_week: 9 }]).ok).toBe(false)
    expect(checkRecurring([{ day_of_week: 2 }, { day_of_week: 2 }])).toEqual({ ok: false, error: 'A day is listed twice.' })
    expect(checkRecurring([{ day_of_week: 2, unavailable_from: '18:00', unavailable_until: '09:00' }]).ok).toBe(false)
  })
  it('saving it names the shifts already rostered that it lands on, and only those still ahead', () => {
    const mine = [{ start_time: '2026-12-22T09:00:00', end_time: '2026-12-22T15:00:00' }, { start_time: '2026-12-26T09:00:00', end_time: '2026-12-26T15:00:00' }, { start_time: '2026-12-26T17:00:00', end_time: '2026-12-26T21:00:00' }, { start_time: '2027-01-02T09:00:00', end_time: '2027-01-02T15:00:00', declined_at: 'x' }]
    const hit = shiftsHit([{ staff_member_id: 's1', day_of_week: 6, specific_date: null, unavailable_from: '08:00', unavailable_until: '16:00' }], mine, '2026-12-23T14:00')
    expect(hit).toHaveLength(1)
    expect(hit[0]).toMatch(/^Sat,? 26 Dec 09:00–15:00$/)
    expect(shiftsHit([{ staff_member_id: 's1', day_of_week: null, specific_date: '2026-12-27' }], mine, '2026-12-23T14:00')).toEqual([])
  })
  it('find cover and the scheduler both leave out someone who said they can\'t', () => {
    const row = { staff_member_id: 's1', day_of_week: null, specific_date: '2026-12-26', unavailable_from: null, unavailable_until: null }
    expect(whyNotFree('s1', '2026-12-26T09:00:00', '2026-12-26T15:00:00', { shifts: [], leave: [], unavailable: [row] })).toBe("can't work that day")
    expect(whyNotFree('s2', '2026-12-26T09:00:00', '2026-12-26T15:00:00', { shifts: [], leave: [], unavailable: [row] })).toBeNull()
    expect(isUnavailable([{ ...row, is_recurring: false } as never], 's1', '2026-12-26', '09:00', '15:00')).toBe(true)
    expect(isUnavailable([{ ...row, is_recurring: false } as never], 's1', '2026-12-27', '09:00', '15:00')).toBe(false)
  })
})
