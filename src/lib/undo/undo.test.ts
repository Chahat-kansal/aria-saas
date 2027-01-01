import { describe, it, expect } from 'vitest'
import { changedSince, differences, inWords, readParts } from './undo'
import { shiftChanges, takeBackShifts } from '@/lib/staff/roster-undo'
import { usableShifts } from '@/lib/staff/roster-shape'

describe('M90 undo keeps only what changed', () => {
  const was = { id: 'p1', name: 'Latte', price: 5, is_active: true, updated_at: 'a', last_scored_at: 'x' }
  it('one column, and never the stamp', () => {
    const p = differences('pos_products', [was], [{ ...was, price: 6, updated_at: 'b', last_scored_at: 'y' }])
    expect(p.rows).toEqual([{ key: 'p1', name: 'Latte', was: { price: 5 }, now: { price: 6 } }])
    expect(inWords([p])).toEqual(['Latte: price A$5.00 → A$6.00'])
  })
  it('nothing changed, nothing kept', () => expect(differences('pos_products', [was], [{ ...was, updated_at: 'b' }]).rows).toEqual([]))
  it('a day of hours is called by its name', () => expect(inWords([differences('business_hours', [{ day_of_week: 1, open_time: '07:00:00', is_closed: false }], [{ day_of_week: 1, open_time: '08:00:00', is_closed: false }])])).toEqual(['Monday: opens 07:00 → opens 08:00']))
  it('a day shut is said as that', () => expect(inWords([differences('business_hours', [{ day_of_week: 0, open_time: '07:00:00', close_time: '16:00:00', is_closed: false }], [{ day_of_week: 0, open_time: null, close_time: null, is_closed: true }])])).toEqual(['Sunday: 07:00 to 16:00 → closed']))
  it('refuses when that column moved again, and only then', () => {
    const r = { key: 'p1', name: 'Latte', was: { price: 5 }, now: { price: 6 } }
    expect(changedSince(r, { ...was, price: 6, name: 'Flat white' })).toBeNull()
    expect(changedSince(r, { ...was, price: 7 })).toBe('Latte was changed again after this.')
    expect(changedSince(r, null)).toMatch(/taken away/)
  })
  it('a list given back in another key order is the same list; a deleted row that is back is not written twice', () => {
    expect(changedSince({ key: 'a', name: 'A', was: {}, now: { trigger_config: { a: 1, b: { c: 2, d: 3 } } } }, { trigger_config: { b: { d: 3, c: 2 }, a: 1 } })).toBeNull()
    expect(changedSince({ key: 'a', name: 'A', was: { name: 'A' }, now: null }, { id: 'a' })).toMatch(/already/)
  })
  it('a promotion used since is still the same promotion here (uses are checked against the redemptions)', () => {
    const p = differences('pos_promotions', [], [{ id: 'x', name: 'Two for one', current_uses: 0 }]).rows[0]
    expect(p.was).toBeNull(); expect(changedSince(p, { id: 'x', name: 'Two for one', current_uses: 3 })).toBeNull()
  })
  it('reads only tables it may write', () => { expect(readParts({ undo: [{ table: 'pos_sales', rows: [] }] })).toBeNull(); expect(readParts({})).toBeNull(); expect(readParts({ undo: [{ table: 'pos_products', rows: [] }] })).toHaveLength(1) })
})
describe('M90 a saved roster draft taken back', () => {
  const s = (id: string, from: string, to: string) => usableShifts([{ id, staff_member_id: 'm' + id, staff_name: 'Mia ' + id, start_time: `2026-12-28T${from}:00`, end_time: `2026-12-28T${to}:00`, break_minutes: 30 }]).shifts[0]
  const a = s('1', '08:00', '16:00'), b = s('2', '09:00', '17:00'), a2 = s('1', '10:00', '16:00'), c = s('3', '12:00', '20:00')
  const changes = shiftChanges([a, b], [a2, c])
  it('moved, taken off and added are each put back, and a shift someone else added stays', () => {
    expect(changes).toHaveLength(3)
    const other = s('9', '06:00', '12:00'), r = takeBackShifts([a2, c, other], changes)
    expect('shifts' in r && r.shifts.map(x => [x.id, x.start_time.slice(11, 16)]).sort()).toEqual([['1', '08:00'], ['2', '09:00'], ['9', '06:00']])
  })
  it('a shift changed again refuses the lot', () => expect(takeBackShifts([s('1', '11:00', '16:00'), c], changes)).toEqual({ error: "Not undone: Mia 1's shift was changed again after this. Nothing was changed." }))
})
