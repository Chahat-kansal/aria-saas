import { describe, it, expect } from 'vitest'
import { describeUtcCron, nextUtcCronRun } from './describe-schedule'

/** FIX-HONESTY-1 — "0 22 * * 0" is Sunday 22:00 UTC: Monday morning in Melbourne, DST-aware. */
describe('describeUtcCron', () => {
  it('summer (AEDT): Mondays at 9:00 am AEDT — the live label said "10 PM AEST"', () => {
    const d = describeUtcCron('0 22 * * 0', 'Australia/Melbourne', new Date('2026-12-20T00:00:00Z'))
    expect(d?.text).toBe('Mondays at 9:00 am AEDT')
    expect(d?.nextRunIso).toBe('2026-12-20T22:00:00.000Z')
  })
  it('winter (AEST): Mondays at 8:00 am AEST', () => {
    expect(describeUtcCron('0 22 * * 0', 'Australia/Melbourne', new Date('2026-07-01T00:00:00Z'))?.text).toBe('Mondays at 8:00 am AEST')
  })
  it('Perth has no DST: Mondays at 6:00 am AWST', () => {
    expect(describeUtcCron('0 22 * * 0', 'Australia/Perth', new Date('2026-12-20T00:00:00Z'))?.text).toBe('Mondays at 6:00 am AWST')
  })
  it('a run already past today rolls to next week', () => {
    expect(nextUtcCronRun('0 22 * * 0', new Date('2026-12-20T23:00:00Z'))?.toISOString()).toBe('2026-12-27T22:00:00.000Z')
  })
  it('a shape it does not understand is unknown (null), never guessed', () => {
    expect(describeUtcCron('*/5 * * * *')).toBeNull()
    expect(describeUtcCron('0 22 1 * *')).toBeNull()
  })
})

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WEEKLY_REPORT_UTC_CRON } from './describe-schedule'

describe('WEEKLY_REPORT_UTC_CRON matches the dispatcher that actually runs the job', () => {
  it('weekly-report is in the h22 dispatcher, gated to UTC Sunday', () => {
    const src = readFileSync(join(__dirname, '..', '..', 'app', 'api', 'cron', 'dispatch', 'h22', 'route.ts'), 'utf8')
    expect(src).toMatch(/name: 'weekly-report', fn: weeklyReport, gate: onUTCDay\(0\)/)
    expect(WEEKLY_REPORT_UTC_CRON).toBe('0 22 * * 0')
  })
})
