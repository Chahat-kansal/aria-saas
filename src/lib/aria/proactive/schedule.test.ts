import { describe, it, expect } from 'vitest'
import { parseScheduleRequest, parseClock, isScheduleDueNow, describeSchedule, venueClock } from './schedule'
import { formatSchedule } from '@/lib/owner-app/jobs'

const MEL = 'Australia/Melbourne'
const PER = 'Australia/Perth'

describe('PARITY-12 P2 · a cadence said in chat', () => {
  it('"every Monday 7am send me takings vs last week"', () => {
    expect(parseScheduleRequest('every Monday 7am send me takings vs last week')).toMatchObject({
      schedule: 'mon_07:00', label: 'every Monday at 7am', kind: 'report', task: 'send me takings vs last week',
    })
  })
  it('"Every Monday, draft the supplier order" is a PREPARED draft, never sent', () => {
    expect(parseScheduleRequest('Every Monday, draft the supplier order')).toMatchObject({ schedule: 'mon_07:00', kind: 'prepared_draft', draft: 'supplier_order' })
  })
  it('weekdays, daily, monthly, pm times', () => {
    expect(parseScheduleRequest('Text me the sales every weekday at 6:30pm')?.schedule).toBe('weekdays_18:30')
    expect(parseScheduleRequest('Send me a summary every night')?.schedule).toBe('daily_20:00')
    expect(parseScheduleRequest('On the 1st of every month email me the BAS position')?.schedule).toBe('monthly_01_07:00')
    expect(parseScheduleRequest('Each Friday at 3 remind me to count the cool room')?.schedule).toBe('fri_15:00')
  })
  it('questions and plain cadences are NOT schedules', () => {
    expect(parseScheduleRequest('How much did I make every Monday last month?')).toBeNull()
    expect(parseScheduleRequest('We get busy every Monday')).toBeNull()
    expect(parseScheduleRequest('What did I take today?')).toBeNull()
  })
  it('an unsupported cadence returns null rather than a wrong one', () => {
    expect(parseScheduleRequest('Send me takings every fortnight')).toBeNull()
    expect(parseScheduleRequest('Send me takings every other Monday')).toBeNull()
  })
  it('clock parsing', () => {
    expect(parseClock('at 7am')).toBe(420)
    expect(parseClock('7.30 pm')).toBe(19 * 60 + 30)
    expect(parseClock('at 19:15')).toBe(19 * 60 + 15)
    expect(parseClock('12pm')).toBe(720)
    expect(parseClock('12am')).toBe(0)
    expect(parseClock('nothing')).toBeNull()
  })
})

describe('PARITY-12 P2 · due in the VENUE timezone, hour-aware, once per venue day', () => {
  const job = (schedule: string, last: string | null = null) => ({ schedule, enabled: true, last_run_at: last })

  it('"Monday 7am" in Melbourne (AEDT, +11) is due at Sunday 20:00 UTC — not at Monday 06:00 UTC', () => {
    expect(isScheduleDueNow(job('mon_07:00'), MEL, new Date('2026-12-20T19:30:00Z'))).toBe(false) // Mon 6:30am
    expect(isScheduleDueNow(job('mon_07:00'), MEL, new Date('2026-12-20T20:00:00Z'))).toBe(true)  // Mon 7:00am
  })
  it('the same "Monday 7am" in Perth (+8) is due at Sunday 23:00 UTC', () => {
    expect(isScheduleDueNow(job('mon_07:00'), PER, new Date('2026-12-20T22:30:00Z'))).toBe(false)
    expect(isScheduleDueNow(job('mon_07:00'), PER, new Date('2026-12-20T23:00:00Z'))).toBe(true)
  })
  it('DST — Melbourne in winter (AEST, +10) is due at Sunday 21:00 UTC', () => {
    expect(isScheduleDueNow(job('mon_07:00'), MEL, new Date('2026-06-14T20:30:00Z'))).toBe(false)
    expect(isScheduleDueNow(job('mon_07:00'), MEL, new Date('2026-06-14T21:00:00Z'))).toBe(true)
  })
  it('runs once per venue day: a later tick the same morning does not fire again', () => {
    expect(isScheduleDueNow(job('mon_07:00', '2026-12-20T20:00:05Z'), MEL, new Date('2026-12-20T23:00:00Z'))).toBe(false)
    expect(isScheduleDueNow(job('daily_07:00', '2026-12-20T20:00:05Z'), MEL, new Date('2026-12-21T20:00:00Z'))).toBe(true)
  })
  it('weekdays skip the weekend; monthly matches the venue date; disabled never runs', () => {
    expect(isScheduleDueNow(job('weekdays_07:00'), MEL, new Date('2026-12-19T21:00:00Z'))).toBe(false) // Sun 8am
    expect(isScheduleDueNow(job('monthly_01_07:00'), MEL, new Date('2026-12-31T21:00:00Z'))).toBe(true) // 1 Jan 8am
    expect(isScheduleDueNow({ schedule: 'daily_07:00', enabled: false, last_run_at: null }, MEL, new Date('2026-12-21T01:00:00Z'))).toBe(false)
  })
  it('the old shapes still work (quarterly, sun_20:00)', () => {
    expect(isScheduleDueNow(job('sun_20:00'), MEL, new Date('2026-12-20T09:00:00Z'))).toBe(true) // Sun 8pm
    expect(isScheduleDueNow(job('quarterly'), MEL, new Date('2026-12-31T21:00:00Z'))).toBe(true)
  })
  it('venue clock', () => {
    expect(venueClock(MEL, new Date('2026-12-20T20:00:00Z'))).toMatchObject({ date: '2026-12-21', weekday: 1, minutes: 420 })
  })
  it('labels: new shapes are described; formatSchedule keeps the old output and reads the new', () => {
    expect(describeSchedule('weekdays_18:30')).toBe('Weekdays 6:30pm')
    expect(formatSchedule('sun_20:00')).toBe('Sunday 8pm')
    expect(formatSchedule('daily_07:00')).toBe('Every day 7am')
    expect(formatSchedule('monthly_01_07:00')).toBe('1st of the month 7am')
  })
})
