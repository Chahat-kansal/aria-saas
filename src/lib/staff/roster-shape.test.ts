import { describe, it, expect } from 'vitest'
import { clashesWithAvailability, moveShiftTime, shiftWeekday, skippedNote, templateShifts, usableShifts } from './roster-shape'

// ROSTER-ONE P3 — run under several server zones. MUTATION CHECKS: moveShiftTime via new Date().toISOString();
// shiftWeekday via getDay(); toShift without the DATE_TIME test.
describe('reading stored shifts', () => {
  const good = { id: 'a', staff_member_id: 's1', staff_name: 'Ana', start_time: '2026-12-21T09:00:00', end_time: '2026-12-21T17:00:00', break_minutes: 30 }
  it('keeps real shifts, counts everything else, never throws', () => {
    const r = usableShifts([good, { day: '2026-12-22', hour: 9, staff_id: 'x' }, null, 7, { ...good, start_time: '09:00' }, { ...good, end_time: undefined }, { ...good, end_time: '2026-12-21T08:00:00' }])
    expect(r.shifts).toHaveLength(1)
    expect(r.skipped).toBe(6)
    expect(r.shifts[0]).toMatchObject({ hours: 7.5, cost_cents: 0, staff_color: '#6366f1', status: 'scheduled' })
    expect(skippedNote(6)).toContain('6 entries')
    for (const junk of [null, undefined, {}, 'x']) expect(usableShifts(junk)).toEqual({ shifts: [], skipped: 0 })
  })
  it('a zoned time becomes the venue\'s clock', () => {
    const z = { ...good, start_time: '2026-12-20T22:00:00.000Z', end_time: '2026-12-21T06:00:00.000Z' }
    expect(usableShifts([z], 'Australia/Melbourne').shifts[0].start_time).toBe('2026-12-21T09:00:00')
    expect(usableShifts([z], 'Australia/Perth').shifts[0].start_time).toBe('2026-12-21T06:00:00')
  })
  it('reads the old generator\'s templates', () => {
    const r = templateShifts([{ staff_id: 's1', staff_name: 'Ana', date: '2026-12-21', start_time: '9:00', end_time: '17:00' }, { staff_id: 's1', date: 'Monday', start_time: '09:00', end_time: '17:00' }, good])
    expect(r.shifts.map(s => s.start_time)).toEqual(['2026-12-21T09:00:00', '2026-12-21T09:00:00'])
    expect(r.skipped).toBe(1)
  })
})

describe('copy last week and weekdays', () => {
  it('keeps the clock time, across both daylight-saving changes', () => {
    expect(moveShiftTime('2026-12-21T09:00:00', 7)).toBe('2026-12-28T09:00:00')
    expect(moveShiftTime('2026-09-28T09:00:00', 7, 'Australia/Melbourne')).toBe('2026-10-05T09:00:00')
    expect(moveShiftTime('2027-03-28T22:00:00.000Z', 7, 'Australia/Melbourne')).toBe('2027-04-05T09:00:00') // 9 am Mon 29 Mar
    expect(moveShiftTime('2026-12-21T07:30:00', 7, 'Australia/Perth')).toBe('2026-12-28T07:30:00')
  })
  it('reads the weekday from the shift\'s own date', () => {
    expect(shiftWeekday('2026-12-21T00:30:00')).toBe(1)
    expect(shiftWeekday('2026-12-21T23:30:00')).toBe(1)
    expect(shiftWeekday('2026-12-19T23:00:00Z', 'Australia/Perth')).toBe(0)
  })
  it('a two-hour unavailability is not the whole day', () => {
    const row = { staff_member_id: 's1', day_of_week: 1, unavailable_from: '12:00:00', unavailable_until: '15:00:00' }
    expect(clashesWithAvailability(row, '2026-12-21T09:00:00', '2026-12-21T12:00:00')).toBe(false)
    expect(clashesWithAvailability(row, '2026-12-21T09:00:00', '2026-12-21T13:00:00')).toBe(true)
    expect(clashesWithAvailability(row, '2026-12-22T09:00:00', '2026-12-22T13:00:00')).toBe(false)
  })
})
