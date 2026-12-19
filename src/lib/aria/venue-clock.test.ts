import { describe, it, expect } from 'vitest'
import { venueClock, upcomingOccasions, formatVenueInstant, venueClockLine } from './venue-clock'
import { zoneAbbreviation, ymdDiffDays } from '@/lib/date-au'

// BRAIN-QUALITY-3 P2. The live moment: Saturday 19 Dec 2026, 18:45 in Sydney/Melbourne = 07:45 UTC.
const LIVE = new Date('2026-12-19T07:45:00Z')

describe('zoneAbbreviation', () => {
  it('Melbourne is AEDT in December and AEST in July', () => {
    expect(zoneAbbreviation('Australia/Melbourne', LIVE)).toBe('AEDT')
    expect(zoneAbbreviation('Australia/Melbourne', new Date('2026-07-19T07:45:00Z'))).toBe('AEST')
  })
  it('Brisbane never gets a phantom DST label; Perth is AWST', () => {
    expect(zoneAbbreviation('Australia/Brisbane', LIVE)).toBe('AEST')
    expect(zoneAbbreviation('Australia/Perth', LIVE)).toBe('AWST')
  })
})

describe('venueClock', () => {
  const c = venueClock('Australia/Melbourne', LIVE)
  it('is the venue calendar, not UTC', () => {
    expect(c.local_date).toBe('2026-12-19')
    expect(c.day_name).toBe('Saturday')
    expect(c.tz_label).toBe('AEDT')
    expect(c.utc_offset).toBe('+11:00')
  })
  it('greets by the venue hour — 18:45 is evening, though it is 07:45 UTC', () => {
    expect(c.greeting).toBe('evening')
  })
  it('Christmas is 6 days away on 19 Dec — computed, not guessed (the brief said 4)', () => {
    const xmas = c.upcoming_dates.find(u => u.name === 'Christmas Day')
    expect(xmas?.days_until).toBe(6)
    expect(venueClockLine(c)).toContain('Christmas Day is in 6 days (2026-12-25)')
  })
})

describe('upcomingOccasions', () => {
  it('rolls into next year (the 2026 table ends on 31 Dec)', () => {
    const u = upcomingOccasions('2027-12-20')
    expect(u.find(x => x.name === 'Christmas Day')?.date).toBe('2027-12-25')
    expect(u.find(x => x.name === "New Year's Day")?.date).toBe('2028-01-01')
  })
  it('de-duplicates an occasion present in both lists', () => {
    const u = upcomingOccasions('2026-12-19')
    expect(u.filter(x => x.name === 'Christmas Day').length).toBe(1)
  })
  it('ymdDiffDays crosses month and year', () => {
    expect(ymdDiffDays('2026-12-19', '2026-12-25')).toBe(6)
    expect(ymdDiffDays('2026-12-31', '2027-01-01')).toBe(1)
  })
})

describe('formatVenueInstant', () => {
  it('a UTC timestamp becomes the owner-local phrase with the right label', () => {
    // 2026-12-19T06:01Z is 17:01 AEDT today.
    expect(formatVenueInstant('2026-12-19T06:01:00Z', 'Australia/Melbourne', LIVE)).toBe('today at 5:01 pm AEDT')
    expect(formatVenueInstant('2026-12-17T22:12:00Z', 'Australia/Melbourne', LIVE)).toBe('yesterday at 9:12 am AEDT')
  })
  it('unknown stays unknown', () => {
    expect(formatVenueInstant(null, 'Australia/Melbourne', LIVE)).toBeNull()
  })
})
