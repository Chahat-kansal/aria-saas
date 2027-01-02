import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatAuTime, normaliseTime, rowsToEditorDays, validateHoursPayload, isAllowedTimezone, timeOptions } from './trading-hours'
import { hoursVerdict } from './pos/till-fraud-watch'
import { isOutsideTradingHours } from './security/export-watch'

// FIX-ROUND-5 P1 — the editor writes what every business_hours reader already parses.

const WEEK = [1, 2, 3, 4, 5, 6, 0].map(d => d === 0
  ? { day_of_week: 0, is_closed: true, open: '', close: '' }
  : { day_of_week: d, is_closed: false, open: '09:00', close: '17:30' })

describe('trading-hours pure helpers', () => {
  it('Australian 12-hour labels', () => {
    expect(formatAuTime('09:00')).toBe('9:00 am')
    expect(formatAuTime('17:30')).toBe('5:30 pm')
    expect(formatAuTime('12:00')).toBe('12:00 pm')
    expect(formatAuTime('00:15')).toBe('12:15 am')
    expect(timeOptions(15)[0]).toEqual({ value: '00:00', label: '12:00 am' })
  })
  it('reads the stored Postgres time shape (HH:MM:SS) back into the editor', () => {
    expect(normaliseTime('09:00:00')).toBe('09:00')
    expect(normaliseTime('25:00')).toBeNull()
    const days = rowsToEditorDays([
      { day_of_week: 0, open_time: null, close_time: null, is_closed: true },
      { day_of_week: 1, open_time: '09:00:00', close_time: '17:00:00', is_closed: false },
    ])
    expect(days.map(d => d.day_of_week)).toEqual([1, 2, 3, 4, 5, 6, 0])
    expect(days[0]).toEqual({ day_of_week: 1, is_closed: false, open: '09:00', close: '17:00' })
    expect(days[6]).toEqual({ day_of_week: 0, is_closed: true, open: '', close: '' })
    // a day with no row stays unset — not invented as 9 to 5
    expect(days[1]).toEqual({ day_of_week: 2, is_closed: false, open: '', close: '' })
  })
  it('validates: seven days, both times, close after open, closed = null times', () => {
    const ok = validateHoursPayload(WEEK)
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.rows.map(r => r.day_of_week)).toEqual([0, 1, 2, 3, 4, 5, 6])
      expect(ok.rows[0]).toEqual({ day_of_week: 0, open_time: null, close_time: null, is_closed: true })
    }
    expect(validateHoursPayload(WEEK.slice(1)).ok).toBe(false)
    expect(validateHoursPayload([...WEEK.slice(1), WEEK[1]]).ok).toBe(false)
    const missing = validateHoursPayload(WEEK.map(d => d.day_of_week === 2 ? { ...d, close: '' } : d))
    expect(missing).toEqual({ ok: false, error: expect.stringMatching(/^Tuesday:/) })
    const backwards = validateHoursPayload(WEEK.map(d => d.day_of_week === 5 ? { ...d, open: '17:00', close: '17:00' } : d))
    expect(backwards).toEqual({ ok: false, error: expect.stringMatching(/^Friday: closing time must be after/) })
  })
  it('MS-MONEY: a late night can be saved; a slip for pm, and a night that runs into the next day, cannot', () => {
    const fri = (open: string, close: string) => validateHoursPayload(WEEK.map(d => d.day_of_week === 5 ? { ...d, is_closed: false, open, close } : d))
    expect(fri('17:00', '02:00').ok).toBe(true); expect(fri('17:00', '00:00').ok).toBe(true); expect(fri('12:00', '06:00').ok).toBe(true)
    for (const [o, c] of [['09:00', '05:00'], ['17:00', '07:00'], ['17:00', '17:00']]) expect(fri(o, c).ok).toBe(false)
    expect(validateHoursPayload(WEEK.map(d => ({ ...d, is_closed: false, open: '04:00', close: '20:00', ...(d.day_of_week === 5 ? { open: '17:00', close: '05:00' } : {}) })))).toEqual({ ok: false, error: expect.stringMatching(/^Friday closes after Saturday opens/) })
  })
  it('time zones: Australian list, or the one the business already has', () => {
    expect(isAllowedTimezone('Australia/Brisbane', null)).toBe(true)
    expect(isAllowedTimezone('Pacific/Auckland', null)).toBe(false)
    expect(isAllowedTimezone('Pacific/Auckland', 'Pacific/Auckland')).toBe(true)
    expect(isAllowedTimezone('Not/AZone', 'Not/AZone')).toBe(false)
  })
})

describe('what the editor writes, the readers parse (closed day vs quiet day)', () => {
  const v = validateHoursPayload(WEEK)
  if (!v.ok) throw new Error('fixture invalid')
  const rows = v.rows
  // Sunday 20 Dec 2026, 11:00 Melbourne (AEDT, UTC+11) = 00:00 UTC; Monday 21 Dec 10:00 Melbourne = Sun 23:00 UTC
  const sundayMel = '2026-12-20T00:00:00Z'
  const mondayOpenMel = '2026-12-20T23:00:00Z'
  const mondayLateMel = '2026-12-21T10:00:00Z' // Monday 21:00 Melbourne
  it('till-fraud-watch: a closed Sunday is closed_day; Monday 10am is open; 9pm is after close', () => {
    expect(hoursVerdict(sundayMel, rows, 'Australia/Melbourne')).toBe('closed_day')
    expect(hoursVerdict(mondayOpenMel, rows, 'Australia/Melbourne')).toBe('open')
    expect(hoursVerdict(mondayLateMel, rows, 'Australia/Melbourne')).toBe('after_close')
  })
  it('export-watch: closed Sunday is outside hours, Monday 10am inside', () => {
    expect(isOutsideTradingHours(new Date(sundayMel), 'Australia/Melbourne', rows)).toBe(true)
    expect(isOutsideTradingHours(new Date(mondayOpenMel), 'Australia/Melbourne', rows)).toBe(false)
  })
  it("menu pages' open-now parse (split(':')) reads the stored strings", () => {
    const r = rows.find(x => x.day_of_week === 1)!
    const [oh, om] = r.open_time!.split(':').map(Number)
    const [ch, cm] = r.close_time!.split(':').map(Number)
    expect([oh, om, ch, cm]).toEqual([9, 0, 17, 30])
  })
  it('the editor is the same storage onboarding seeds: business_hours, day_of_week 0=Sun, HH:MM', () => {
    const prov = readFileSync(join(process.cwd(), 'src/app/api/onboarding/provision/route.ts'), 'utf8')
    expect(prov).toContain(".from('business_hours')")
    // 2 Jan 2027: it used to seed 9 to 6 for every shop, which customers were then shown. Only hours the owner confirmed are saved now.
    expect(prov).not.toMatch(/open_time: '\d/)
    expect(prov).toContain('if (own.ok) {')
    // the onboarding seed no longer discards its insert error (RULE 7) — a failed seed fails the step
    expect(prov).toContain('if (hoursErr) throw new Error(hoursErr.message)')
    const route = readFileSync(join(process.cwd(), 'src/app/api/settings/trading-hours/route.ts'), 'utf8')
    expect(route).toContain(".from('business_hours')")
    expect(route).toContain("onConflict: 'business_id,day_of_week'")
  })
})
