import { describe, expect, it } from 'vitest'
import { fromTypedTime, toTypedTime, venueDay, venueDayTime, venueHm, venueYmd } from './venue-time'

// PHONE-PASS P4 — 22:30 UTC on 22 Dec is 9:30 am on 23 Dec in Melbourne (daylight saving) and 8:30 am in Brisbane.
const at = '2026-12-22T22:30:00+00:00'
describe('an instant is written on the venue’s clock', () => {
  it('time and day', () => {
    expect(venueHm(at, 'Australia/Melbourne')).toBe('09:30')
    expect(venueYmd(at, 'Australia/Melbourne')).toBe('2026-12-23')
    expect(venueHm(at, 'Australia/Brisbane')).toBe('08:30')
    expect(venueDay(at, 'Australia/Melbourne')).toMatch(/23 Dec/)
    expect(venueDayTime(at, 'Australia/Melbourne')).toMatch(/23 Dec.*09:30/)
  })
  it('no zone on file means Melbourne, never UTC', () => { expect(venueHm(at, null)).toBe('09:30') })
  it('nothing stored is a dash', () => { expect(venueHm(null, null)).toBe('—'); expect(venueDay(undefined, null)).toBe('—') })
})
describe('a typed date-time is the venue’s time', () => {
  it('9 am typed is stored as 10 pm UTC the day before, and reads back as 9 am', () => {
    const sent = fromTypedTime('2026-12-23T09:00', 'Australia/Melbourne')
    expect(sent).toBe('2026-12-22T22:00:00.000Z')
    expect(toTypedTime(sent, 'Australia/Melbourne')).toBe('2026-12-23T09:00')
  })
  it('winter has no daylight saving', () => { expect(fromTypedTime('2026-07-01T09:00', 'Australia/Melbourne')).toBe('2026-06-30T23:00:00.000Z') })
  it('an empty field sends null', () => { expect(fromTypedTime('', null)).toBeNull(); expect(toTypedTime(null, null)).toBe('') })
})
