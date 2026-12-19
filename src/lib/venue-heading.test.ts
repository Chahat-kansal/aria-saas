// FIX-SWEEP-B (20 Dec 2026) — coordinator, seen live: the dashboard greeting used venue time but the heading under it
// used the browser's date. venueHeading() derives both from ONE instant in the venue's zone.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { venueHeading, currentGreeting } from './greeting'

describe('venueHeading — greeting and date from one venue clock', () => {
  it('just after midnight in Melbourne the date is already the venue’s new day (UTC is still the 19th)', () => {
    const at = new Date('2026-12-19T14:30:00Z') // 01:30 AEDT Sunday 20 Dec
    expect(venueHeading('Australia/Melbourne', at)).toEqual({ greeting: 'morning', dateLabel: 'Sunday 20 December 2026' })
  })
  it('Perth is a different day at the same instant', () => {
    const at = new Date('2026-12-19T14:30:00Z') // 22:30 AWST Saturday 19 Dec
    expect(venueHeading('Australia/Perth', at)).toEqual({ greeting: 'evening', dateLabel: 'Saturday 19 December 2026' })
  })
  it('agrees with currentGreeting (same rule as the greeting already shipped)', () => {
    expect(venueHeading('Australia/Melbourne').greeting).toBe(currentGreeting('Australia/Melbourne'))
  })
  it('a missing/invalid zone falls back to Melbourne like every date helper', () => {
    const at = new Date('2026-12-19T14:30:00Z')
    expect(venueHeading(null, at).dateLabel).toBe('Sunday 20 December 2026')
    expect(venueHeading('Not/AZone', at).dateLabel).toBe('Sunday 20 December 2026')
  })
})

describe('the dashboard passes the venue date down', () => {
  const root = join(__dirname, '..')
  it('server page computes one venueHeading and passes both values', () => {
    const s = readFileSync(join(root, 'app', 'dashboard', 'page.tsx'), 'utf8')
    expect(s).toContain('const vh = venueHeading(business.timezone);')
    expect((s.match(/greeting=\{vh\.greeting\} dateLabel=\{vh\.dateLabel\}/g) ?? []).length).toBe(2)
  })
  it('RetailDashboard renders the passed date, browser date only as fallback', () => {
    const s = readFileSync(join(root, 'components', 'dashboard', 'RetailDashboard.tsx'), 'utf8')
    expect(s).toContain('{dateLabel ?? TODAY_STR()}')
  })
})
