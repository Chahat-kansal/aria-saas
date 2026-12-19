import { describe, it, expect } from 'vitest'
import { reconcileDayCounts, upcomingDatesFromContext } from './day-count-check'
import { venueClock, venueClockLine } from './venue-clock'

// The live case: Saturday 19 Dec 2026, 6:41 pm Melbourne.
const LIVE = new Date('2026-12-19T07:41:00Z')
const clock = venueClock('Australia/Melbourne', LIVE)
const up = clock.upcoming_dates

describe('venueClockLine carries every trade-peak count (ASK-MOBILE-3 C)', () => {
  it('names Christmas Eve, Christmas Day, Boxing Day, NYE and New Year with computed counts', () => {
    const line = venueClockLine(clock)
    for (const s of ['Christmas Eve is in 5 days', 'Christmas Day is in 6 days', 'Boxing Day is in 7 days',
      "New Year's Eve is in 12 days", "New Year's Day is in 13 days"]) expect(line).toContain(s)
    expect(line).toMatch(/never work one out yourself/)
  })
})

describe('upcomingDatesFromContext', () => {
  it('round-trips the venue_clock JSON exactly as the council context serialises it', () => {
    const ctx = JSON.stringify({ business_health: { venue_clock: { ...clock, summary: venueClockLine(clock) } } })
    expect(upcomingDatesFromContext(ctx)).toEqual(up)
  })
  it('is empty without a clock (unknown stays unknown)', () => {
    expect(upcomingDatesFromContext('{"revenue":1}')).toEqual([])
    expect(upcomingDatesFromContext(undefined)).toEqual([])
  })
})

describe('reconcileDayCounts', () => {
  it('fixes the live contradiction: "Christmas ... (5 days away)" becomes 6, the correct one stays', () => {
    const live = 'Get stock in before Christmas trading kicks in (5 days away). Christmas (6 days) is your biggest week.'
    const r = reconcileDayCounts(live, up)
    expect(r.text).toBe('Get stock in before Christmas trading kicks in (6 days away). Christmas (6 days) is your biggest week.')
    expect(r.corrections).toEqual([{ name: 'Christmas Day', said: 5, fact: 6 }])
  })
  it('keeps Christmas Eve distinct from Christmas, and handles "N days until X" and words', () => {
    const r = reconcileDayCounts('Christmas Eve is 5 days away. It is four days until Boxing Day. NYE in 3 days.', up)
    expect(r.text).toBe('Christmas Eve is 5 days away. It is 7 days until Boxing Day. NYE in 12 days.')
  })
  it('never touches counts with no named date nearby, or across a sentence break', () => {
    const t = 'Sales were flat for 5 days. Christmas is coming.'
    expect(reconcileDayCounts(t, up).text).toBe(t)
    expect(reconcileDayCounts('Your roster covers 14 days and has gaps.', up).text).toBe('Your roster covers 14 days and has gaps.')
  })
  it('does nothing without facts', () => {
    const t = 'Christmas (5 days)'
    expect(reconcileDayCounts(t, []).text).toBe(t)
  })
})
