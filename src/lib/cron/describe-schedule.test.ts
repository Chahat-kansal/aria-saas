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
import { WEEKLY_REPORT_UTC_CRON, COUNCIL_UTC_CRON, XERO_AUTO_SYNC_UTC_CRON, SCHEDULED_REPORTS_UTC_CRON } from './describe-schedule'

describe('WEEKLY_REPORT_UTC_CRON matches the dispatcher that actually runs the job', () => {
  it('weekly-report is in the h22 dispatcher, gated to UTC Sunday', () => {
    const src = readFileSync(join(__dirname, '..', '..', 'app', 'api', 'cron', 'dispatch', 'h22', 'route.ts'), 'utf8')
    expect(src).toMatch(/name: 'weekly-report', fn: weeklyReport, gate: onUTCDay\(0\)/)
    expect(WEEKLY_REPORT_UTC_CRON).toBe('0 22 * * 0')
  })
})

// FIX-SWEEP-B — the schedules UI copy used to print as a fixed "AEST" time, pinned to their dispatchers.
describe('owner-facing schedule constants match the dispatcher that runs each job', () => {
  const disp = (h: string) => readFileSync(join(__dirname, '..', '..', 'app', 'api', 'cron', 'dispatch', h, 'route.ts'), 'utf8')
  const vercel = readFileSync(join(__dirname, '..', '..', '..', 'vercel.json'), 'utf8')
  it.each([
    ['council-session', COUNCIL_UTC_CRON, 'h20'],
    ['xero-auto-sync', XERO_AUTO_SYNC_UTC_CRON, 'h01'],
    ['send-scheduled-reports', SCHEDULED_REPORTS_UTC_CRON, 'h20'],
  ])('%s runs from %s', (job, expr, h) => {
    expect(disp(h)).toContain(`name: '${job}'`)
    expect(expr).toBe(`0 ${Number(h.slice(1))} * * *`)
    expect(vercel).toMatch(new RegExp(`"path": "/api/cron/dispatch/${h}",\\s*"schedule": "${expr.replace(/\*/g, '\\*')}"`))
  })
  it('council reads as 7:00 am AEDT in Melbourne summer, 6:00 am AEST in winter', () => {
    expect(describeUtcCron(COUNCIL_UTC_CRON, 'Australia/Melbourne', new Date('2026-12-20T00:00:00Z'))?.text).toBe('Every day at 7:00 am AEDT')
    expect(describeUtcCron(COUNCIL_UTC_CRON, 'Australia/Melbourne', new Date('2026-07-01T00:00:00Z'))?.text).toBe('Every day at 6:00 am AEST')
  })
})
