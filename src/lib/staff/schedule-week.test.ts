import { describe, it, expect, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mondayOf, venueMonday, venueToday, weekDatesFrom, shiftWeek, venueDayWindow } from './schedule-week'

// FIX-ROUND-5 P2 — the Staff page's week must be the venue's Mon–Sun whatever zone the DEVICE is in.
// Node honours a runtime change of process.env.TZ, so each case below really runs "on" that device.

const ORIGINAL_TZ = process.env.TZ
afterAll(() => { process.env.TZ = ORIGINAL_TZ })

/** The formula the page used before this phase — kept here only to prove the test can see the bug. */
const oldWeekDates = (ws: string) => Array.from({ length: 7 }, (_, i) => { const d = new Date(ws + 'T00:00:00'); d.setDate(d.getDate() + i); return d.toISOString().slice(0, 10) })

for (const deviceTz of ['Australia/Melbourne', 'UTC', 'Australia/Perth']) {
  describe(`device zone ${deviceTz}`, () => {
    it('the week runs Monday to Sunday on the calendar dates asked for', () => {
      process.env.TZ = deviceTz
      const days = weekDatesFrom('2026-12-14')
      expect(days).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
      expect(new Date(days[0] + 'T12:00:00Z').getUTCDay()).toBe(1)
      expect(new Date(days[6] + 'T12:00:00Z').getUTCDay()).toBe(0)
    })
    it('prev / next move exactly one week, across a month end', () => {
      process.env.TZ = deviceTz
      expect(shiftWeek('2026-12-28', 1)).toBe('2027-01-04')
      expect(shiftWeek('2026-12-28', -1)).toBe('2026-12-21')
    })
    it("this week's Monday is the VENUE's: Mon 21 Dec 2026 08:00 in Melbourne is still Sun 20 Dec in UTC", () => {
      process.env.TZ = deviceTz
      const at = new Date('2026-12-20T21:00:00Z') // = Mon 21 Dec 08:00 AEDT
      expect(venueToday('Australia/Melbourne', at)).toBe('2026-12-21')
      expect(venueMonday('Australia/Melbourne', at)).toBe('2026-12-21')
      // the same instant for a Perth venue (UTC+8) is Mon 05:00 — still Monday
      expect(venueMonday('Australia/Perth', at)).toBe('2026-12-21')
      // a UTC-clock venue (not a real case here) would still be in the week of 14 Dec
      expect(venueMonday('UTC', at)).toBe('2026-12-14')
    })
    it("a day's window is the venue's midnight-to-midnight, as true UTC instants", () => {
      process.env.TZ = deviceTz
      expect(venueDayWindow('2026-12-21', '2026-12-27', 'Australia/Melbourne')).toEqual({
        from: '2026-12-20T13:00:00.000Z', // 00:00 AEDT
        to: '2026-12-27T12:59:59.000Z',   // 23:59:59 AEDT
      })
      expect(venueDayWindow('2026-07-06', '2026-07-06', 'Australia/Melbourne').from).toBe('2026-07-05T14:00:00.000Z') // AEST, no DST
    })
  })
}

describe('the old formula was a day off on an Australian device (why this phase exists)', () => {
  it('Melbourne: the old week started on the Sunday before; UTC device: it looked right', () => {
    process.env.TZ = 'Australia/Melbourne'
    expect(oldWeekDates('2026-12-14')[0]).toBe('2026-12-13')
    expect(weekDatesFrom('2026-12-14')[0]).toBe('2026-12-14')
    process.env.TZ = 'UTC'
    expect(oldWeekDates('2026-12-14')[0]).toBe('2026-12-14')
  })
  it('mondayOf handles a Sunday (goes back six days, not forward one)', () => {
    expect(mondayOf('2026-12-20')).toBe('2026-12-14')
    expect(mondayOf('2026-12-21')).toBe('2026-12-21')
  })
})

describe('the Staff page uses the venue-week helpers, not local-midnight-as-UTC', () => {
  const page = readFileSync(join(process.cwd(), 'src/app/dashboard/staff/page.tsx'), 'utf8')
  it('no date in the page is built by toISOString().slice(0, 10) any more', () => {
    expect(page).not.toMatch(/toISOString\(\)\.slice\(0, 10\)/)
    expect(page).not.toContain("T00:00:00&to=")
  })
  // TEAM-4 — the Staff page's own roster and timesheet tabs are gone; the pages they duplicated are held to the same rule.
  it('today, the roster page and the timesheets page read their week from schedule-week', () => {
    // TEAM-7 — Today's roster is read by the server for "Who is in now"; what the page itself still reads is the venue's day.
    expect(page).toContain('venueDayWindow(day, day, tz)')
    expect(readFileSync(join(process.cwd(), 'src/lib/staff/whos-in-load.ts'), 'utf8')).toContain('venueToday(tz, now)')
    expect(readFileSync(join(process.cwd(), 'src/app/dashboard/staff/roster/page.tsx'), 'utf8')).toContain('weekDatesFrom(weekStart)')
    expect(readFileSync(join(process.cwd(), 'src/app/dashboard/staff/timesheets/page.tsx'), 'utf8')).toContain('venueMonday')
  })
})

describe('sibling Staff pages start on the venue Monday too', () => {
  it('Timesheets and Roster no longer derive Monday from local time as a UTC date', () => {
    for (const f of ['src/app/dashboard/staff/timesheets/page.tsx', 'src/app/dashboard/staff/roster/page.tsx']) {
      const src = readFileSync(join(process.cwd(), f), 'utf8')
      expect(src).toContain('return venueMonday(tz,')
      expect(src).not.toMatch(/setDate\(d\.getDate\(\) \+ diff\)/)
    }
  })
})

