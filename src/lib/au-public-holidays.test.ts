import { describe, it, expect } from 'vitest'
import {
  AU_HOLIDAY_COVERAGE, AU_PUBLIC_HOLIDAYS, AU_STATES, auPublicHolidayDates, isAuPublicHoliday, normaliseAuState,
} from './au-public-holidays'
import { PUBLIC_HOLIDAYS } from './staff/award-rates'
import { upcomingOccasions } from './aria/venue-clock'

// FIX-MONEY-1 — every holiday copy ended in 2026 and past that every day was silently ordinary.
describe('au-public-holidays — the ONE table', () => {
  it('knows 2027 for every state (Fair Work 2027 page)', () => {
    for (const s of AU_STATES) {
      expect(isAuPublicHoliday('2027-01-01', s)).toBe(true)
      expect(isAuPublicHoliday('2027-03-26', s)).toBe(true) // Good Friday
      expect(isAuPublicHoliday('2027-12-27', s)).toBe(true) // Christmas substitute (25th is a Saturday)
    }
    expect(isAuPublicHoliday('2027-06-14', 'VIC')).toBe(true)  // King's Birthday
    expect(isAuPublicHoliday('2027-06-14', 'QLD')).toBe(false) // QLD's is in October
    expect(isAuPublicHoliday('2027-10-04', 'QLD')).toBe(true)
    expect(isAuPublicHoliday('2027-09-27', 'WA')).toBe(true)
    expect(isAuPublicHoliday('2027-11-02', 'VIC')).toBe(true)  // Melbourne Cup
  })

  it('knows VIC 2028 (business.vic.gov.au)', () => {
    expect(isAuPublicHoliday('2028-01-03', 'VIC')).toBe(true) // New Year replacement
    expect(isAuPublicHoliday('2028-04-14', 'VIC')).toBe(true) // Good Friday
    expect(isAuPublicHoliday('2028-11-07', 'VIC')).toBe(true)
    expect(isAuPublicHoliday('2028-11-08', 'VIC')).toBe(false)
  })

  it('answers UNKNOWN (null) past the table, never "ordinary day"', () => {
    expect(isAuPublicHoliday('2028-12-25', 'NSW')).toBeNull() // NSW not published for 2028
    expect(isAuPublicHoliday('2029-01-01', 'VIC')).toBeNull()
    expect(isAuPublicHoliday('2025-06-01', 'VIC')).toBeNull()
    for (const s of AU_STATES) expect(isAuPublicHoliday('2030-12-25', s)).toBeNull()
  })

  it('VIC AFL Grand Final eve 2027 is not fixed yet → Fridays in its window are unknown', () => {
    expect(isAuPublicHoliday('2027-09-24', 'VIC')).toBeNull()
    expect(isAuPublicHoliday('2027-09-23', 'VIC')).toBe(false) // a Thursday
    expect(isAuPublicHoliday('2026-09-25', 'VIC')).toBe(true)  // 2026 is fixed
  })

  it('part-day and regional days are not whole-day statewide holidays', () => {
    expect(isAuPublicHoliday('2026-12-24', 'SA')).toBe(false)
    expect(isAuPublicHoliday('2026-08-12', 'QLD')).toBe(false)
    expect(AU_PUBLIC_HOLIDAYS.some(h => h.date === '2026-12-24' && h.part_day)).toBe(true)
  })

  it('every row sits inside its states\' coverage and is a real calendar date', () => {
    for (const h of AU_PUBLIC_HOLIDAYS) {
      expect(new Date(h.date + 'T00:00:00Z').toISOString().slice(0, 10)).toBe(h.date)
      for (const s of h.states) {
        expect(h.date >= AU_HOLIDAY_COVERAGE[s].from && h.date <= AU_HOLIDAY_COVERAGE[s].to).toBe(true)
      }
    }
  })

  it('normalises state spellings and refuses to guess', () => {
    expect(normaliseAuState(' vic ')).toBe('VIC')
    expect(normaliseAuState('Victoria')).toBe('VIC')
    expect(normaliseAuState('New South Wales')).toBe('NSW')
    expect(normaliseAuState('Narnia')).toBeNull()
    expect(normaliseAuState(null)).toBeNull()
  })

  it("award-rates' PUBLIC_HOLIDAYS reads the table (VIC) — the wrong 2026-06-01 is gone, 2027 is in", () => {
    expect(PUBLIC_HOLIDAYS).toEqual(auPublicHolidayDates('VIC'))
    expect(PUBLIC_HOLIDAYS).not.toContain('2026-06-01')
    expect(PUBLIC_HOLIDAYS).toContain('2026-06-08')
    expect(PUBLIC_HOLIDAYS).toContain('2027-12-28')
  })

  it("the venue clock names 2027's Easter, which no 2026-only table could", () => {
    const u = upcomingOccasions('2027-03-20', 'VIC')
    expect(u.find(x => x.date === '2027-03-26')?.name).toBe('Good Friday')
  })
})
