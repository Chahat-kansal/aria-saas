import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: vi.fn() }))
import { isOutsideTradingHours, evaluateExport, buildExportAlertCopy, localClock, LARGE_EXPORT_ROWS, exportSeverity, findRecentNewDeviceSignIn, type HoursRow } from './export-watch'

const TZ = 'Australia/Melbourne'
// 19 Dec 2026 is a Saturday. Melbourne is UTC+11 (AEDT).
const satAt = (hhmm: string) => new Date(`2026-12-19T${hhmm}:00+11:00`)
const HOURS: HoursRow[] = [
  { day_of_week: 6, open_time: '07:00:00', close_time: '15:00:00', is_closed: false }, // Saturday
  { day_of_week: 0, open_time: null, close_time: null, is_closed: true },              // Sunday closed
]

describe('localClock', () => {
  it('uses the business timezone, Sunday = 0', () => {
    expect(localClock(satAt('10:30'), TZ)).toEqual({ dow: 6, minutes: 630 })
  })
})

describe('isOutsideTradingHours', () => {
  it('inside hours → false', () => expect(isOutsideTradingHours(satAt('10:00'), TZ, HOURS)).toBe(false))
  it('within the 60-min closing grace → false', () => expect(isOutsideTradingHours(satAt('15:45'), TZ, HOURS)).toBe(false))
  it('late night → true', () => expect(isOutsideTradingHours(satAt('23:30'), TZ, HOURS)).toBe(true))
  it('closed day → true', () => expect(isOutsideTradingHours(new Date('2026-12-20T12:00:00+11:00'), TZ, HOURS)).toBe(true))
  it('no hours on file for that day → UNKNOWN (null), never claimed', () => {
    expect(isOutsideTradingHours(satAt('23:30'), TZ, [])).toBeNull()
  })
  it('overnight trading (bar 18:00–02:00): 01:00 is inside', () => {
    // MS-MONEY: 1 am Saturday belongs to Friday night, so the fixture has both nights.
    const bar: HoursRow[] = [5, 6].map(d => ({ day_of_week: d, open_time: '18:00', close_time: '02:00', is_closed: false }))
    expect(isOutsideTradingHours(satAt('01:00'), TZ, bar)).toBe(false)
    expect(isOutsideTradingHours(satAt('10:00'), TZ, bar)).toBe(true)
  })
})

describe('evaluateExport', () => {
  it('small export in hours → no flags', () => {
    expect(evaluateExport({ kind: 'customers', rowCount: 12, at: satAt('10:00'), timezone: TZ, hours: HOURS }).flags).toEqual([])
  })
  it('whole customer list at 23:30 → large + outside hours', () => {
    expect(evaluateExport({ kind: 'customers', rowCount: 1240, at: satAt('23:30'), timezone: TZ, hours: HOURS }).flags)
      .toEqual(['large', 'outside_trading_hours'])
  })
  it('staff threshold is its own', () => {
    expect(evaluateExport({ kind: 'staff', rowCount: LARGE_EXPORT_ROWS.staff, at: satAt('10:00'), timezone: TZ, hours: HOURS }).flags).toEqual(['large'])
  })
  it('unknown hours never produce an outside-hours flag', () => {
    expect(evaluateExport({ kind: 'customers', rowCount: 5, at: satAt('03:00'), timezone: TZ, hours: [] }).flags).toEqual([])
  })
})

describe('buildExportAlertCopy', () => {
  it('states who, what, how many and why — and that nothing was blocked', () => {
    const c = buildExportAlertCopy({ kind: 'customers', rowCount: 1240, flags: ['large', 'outside_trading_hours'], actor: 'mgr@example.com (manager)', at: satAt('23:30'), timezone: TZ, source: 'Customers CSV download' })
    expect(c.title).toBe('1,240 customer records were exported outside trading hours — was this you?')
    expect(c.subtitle).toContain('mgr@example.com (manager)')
    expect(c.subtitle).toContain('Nothing was blocked')
    expect(c.reason).toMatch(/large export/)
    expect(c.reason).toMatch(/outside your trading hours/)
  })
})

// SCAM-QW4 — the export ⨝ new-device sign-in join.
describe('export after a new-device sign-in', () => {
  const at = satAt('10:00')
  const hoursAgo = (h: number) => new Date(at.getTime() - h * 3_600_000).toISOString()
  const seen = (h: number, verdict: string) => ({
    created_at: hoursAgo(h),
    metadata: { verdict, device: { kind: 'desktop', os: 'Windows', browser: 'Edge' }, geo: { city: 'Lagos', region: null, country: 'NG' } },
  })

  it('finds only new_* sightings inside the window, newest first', () => {
    expect(findRecentNewDeviceSignIn([seen(2, 'known'), seen(30, 'new_device')], at)).toBeNull()
    const r = findRecentNewDeviceSignIn([seen(5, 'new_device'), seen(1, 'new_location'), seen(-1, 'new_device')], at)
    expect(r).toMatchObject({ verdict: 'new_location', device: 'Edge on Windows', location: 'Lagos, NG', at: hoursAgo(1) })
  })

  it('a small in-hours export after a new device is now flagged (high); without one it stays clean', () => {
    const nd = findRecentNewDeviceSignIn([seen(3, 'new_device')], at)
    const joined = evaluateExport({ kind: 'customers', rowCount: 12, at, timezone: TZ, hours: HOURS, recentNewDevice: nd }).flags
    expect(joined).toEqual(['after_new_device_sign_in'])
    expect(exportSeverity(joined)).toBe('high')
    expect(evaluateExport({ kind: 'customers', rowCount: 12, at, timezone: TZ, hours: HOURS, recentNewDevice: null }).flags).toEqual([])
  })

  it('large + new device → critical, and the card says possible account takeover', () => {
    const nd = findRecentNewDeviceSignIn([seen(3, 'new_device_and_location')], at)
    const flags = evaluateExport({ kind: 'customers', rowCount: 1240, at, timezone: TZ, hours: HOURS, recentNewDevice: nd }).flags
    expect(flags).toEqual(['large', 'after_new_device_sign_in'])
    expect(exportSeverity(flags)).toBe('critical')
    expect(exportSeverity(['large'])).toBe('high')
    const c = buildExportAlertCopy({ kind: 'customers', rowCount: 1240, flags, actor: 'You', at, timezone: TZ, source: 'Full business export', recentNewDevice: nd })
    expect(c.title).toMatch(/^Possible account takeover: /)
    expect(c.title).toContain('soon after a new-device sign-in')
    expect(c.reason).toContain('Edge on Windows, Lagos, NG')
    expect(c.subtitle).toContain('Nothing was blocked')
  })
})
