import { execSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { superGuaranteePct, superRateFor, withholdingCents } from './pay-tax'

describe('PAYG matches the ATO sample amounts (NAT 1004, from 1 July 2026)', () => {
  // [weekly pay, no threshold, threshold claimed] and the fortnightly pair — copied from the schedule's sample data.
  it.each([[1134, 292, 181], [1282, 339, 229], [1844, 519, 409], [1845, 519, 409], [2119, 607, 497], [2120, 607, 497], [2245, 647, 537]])('$%i a week', (pay, none, claimed) => {
    expect(withholdingCents(pay * 100, 'weekly', false)).toBe(none * 100)
    expect(withholdingCents(pay * 100, 'weekly', true)).toBe(claimed * 100)
    expect(withholdingCents(pay * 200, 'fortnightly', false)).toBe(none * 200)
    expect(withholdingCents(pay * 200, 'fortnightly', true)).toBe(claimed * 200)
  })
  it('nothing on small pays with the threshold, and it never falls as pay rises', () => {
    expect(withholdingCents(36000, 'weekly', true)).toBe(0)
    for (const c of [true, false]) for (let p = 1, last = 0; p < 5000; p++) { const t = withholdingCents(p * 100, 'weekly', c); expect(t).toBeGreaterThanOrEqual(last); last = t }
  })
  it('monthly is the weekly amount × 13 ÷ 3, to the dollar', () => {
    expect(withholdingCents(500000, 'monthly', true)).toBe(Math.round(withholdingCents(Math.floor(500000 * 3 / 13), 'weekly', true) / 100 * 13 / 3) * 100)
  })
})

describe('super', () => {
  it('12% now, 11.5% for a pay made in 2024–25, and a saved 11.5% is lifted to the law', () => {
    expect(superGuaranteePct('2026-12-23')).toBe(12)
    expect(superGuaranteePct('2025-06-30')).toBe(11.5)
    expect(superRateFor(11.5, '2026-12-23')).toBe(12)
    expect(superRateFor(null, '2026-12-23')).toBe(12)
    expect(superRateFor(15, '2026-12-23')).toBe(15)
  })
  it('no screen, route or prompt still uses 11.5% as today’s rate', () => {
    const hits = execSync("grep -rnE 'superannuation_rate[^\\n]{0,40}11\\.5|0\\.115\\b|superannuation (at|is)? ?11\\.5|11\\.5% (super|AU|\\(2026)|Superannuation: 11\\.5' src --include=*.ts --include=*.tsx || true", { cwd: process.cwd() }).toString().split('\n')
      .filter(l => l && !/\.test\.ts|aria-voice-guide|baked-glows|pay-tax\.ts/.test(l)) // the voice guide is a locked file: listed for the founder
    expect(hits).toEqual([])
  })
})
