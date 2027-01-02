/** MS-MONEY — one shop, open 17:00 to 02:00 on Friday and Saturday and 09:00 to 17:00 otherwise, asked of everything that reads opening hours. */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { daySpan, lastNight, spanAt, type HoursRow } from './trading-hours'
import { openingStatus } from './public/opening-status'
import { hoursVerdict } from './pos/till-fraud-watch'
import { isOutsideTradingHours } from './security/export-watch'
import { appointmentProblem } from './widget/appointment'
import { tradingHoursFact } from './aria/ask/context-facts'
import { usualNights } from './staff/usual-nights'
import { scheduleWeek } from './staff/scheduler'
import { hoursShown } from './staff/dayline'
import { hoursNeeded } from './staff/sales-plan'
import { outsideHours } from './licence/alcohol'

const TZ = 'Australia/Brisbane' // no daylight saving: +10
const at = (ymd: string, hm: string) => new Date(`${ymd}T${hm}:00+10:00`)
const row = (d: number, open: string, close: string): HoursRow => ({ day_of_week: d, open_time: open, close_time: close, is_closed: false })
const day = [1, 2, 3, 4].map(d => row(d, '09:00:00', '17:00:00')), bar: HoursRow[] = [{ day_of_week: 0, open_time: null, close_time: null, is_closed: true }, ...day, row(5, '17:00:00', '02:00:00'), row(6, '17:00:00', '02:00:00')]
const SAT = '2026-12-19', SUN = '2026-12-20', MON = '2026-12-21'

describe('open until 2 am', () => {
  it('the helper: ordinary hours as stored, a late close past 1440, last night first', () => {
    expect(daySpan(day[0])).toEqual({ open: 540, close: 1020 }); expect(daySpan(bar[5])).toEqual({ open: 1020, close: 1560 }); expect(daySpan(bar[0])).toBeNull()
    expect(spanAt(bar, 0, 60)?.dow).toBe(6); expect(spanAt(bar, 0, 120)).toBeNull(); expect(lastNight(bar, 1, 60)).toBeNull()
  })
  it('the open badge, to the minute', () => {
    expect(openingStatus(bar, TZ, at(SAT, '23:59'))).toMatchObject({ state: 'open', label: 'Open until 2:00 am' })
    expect(openingStatus(bar, TZ, at(SUN, '01:59'))).toMatchObject({ state: 'open', label: 'Open until 2:00 am' })
    expect(openingStatus(bar, TZ, at(SUN, '02:00'))).toMatchObject({ state: 'closed', label: 'Closed today, opens tomorrow 9:00 am' })
    expect(openingStatus(bar, TZ, at(MON, '01:00')).label).toBe('Closed now, opens 9:00 am')
  })
  it('till checks, export checks, the website chat and Ask Aria agree', () => {
    expect(hoursVerdict(at(SUN, '01:00').toISOString(), bar, TZ)).toBe('open'); expect(hoursVerdict(at(SUN, '02:30').toISOString(), bar, TZ)).toBe('soon_after_close'); expect(hoursVerdict(at(SUN, '11:00').toISOString(), bar, TZ)).toBe('closed_day')
    expect(isOutsideTradingHours(at(SUN, '01:00'), TZ, bar)).toBe(false); expect(isOutsideTradingHours(at(SUN, '11:00'), TZ, bar)).toBe(true)
    const ask = (date: string, time: string) => appointmentProblem({ date, time, leadDays: 30, hours: bar, timezone: TZ, at: at('2026-12-18', '10:00') })
    expect(ask(SAT, '23:00')).toBeNull(); expect(ask(SUN, '01:00')).toBeNull(); expect(ask(SUN, '03:00')).toContain('closed on Sundays'); expect(ask(SAT, '12:00')).toContain('We are open 5:00 pm to 2:00 am')
    expect(tradingHoursFact(bar, 'Sunday', '01:00')).toContain("OPEN on last night's hours (closes 2:00 am)"); expect(tradingHoursFact(bar, 'Saturday', '20:00')).toContain('closes 2:00 am tomorrow morning'); expect(tradingHoursFact(bar, 'Monday', '10:00')).toContain('(closes 5:00 pm today)')
  })
  it('a bar shift is not night work', () => {
    const shifts = [11, 18, 25].map(d => ({ staff_member_id: 'a', start_time: `2026-12-${d}T18:00:00`, end_time: `2026-12-${d + 1}T02:00:00` }))
    expect(usualNights(shifts, bar)).toEqual({})
  })
  it('the roster is built to closing time, across midnight, and drawn there', () => {
    let n = 0
    const r = scheduleWeek({ weekStart: '2027-02-01', timezone: TZ, state: 'QLD', awards: ['restaurant'], staff: ['Ana', 'Ben', 'Cas', 'Dee', 'Eli'].map(x => ({ id: x, name: x, employment_type: 'casual', position: null })), hours: bar, unavailable: [], leave: [], sales: { byDowHour: {}, tradedDays: {} }, rules: [{ outlet_id: null, day_of_week: 6, hour_of_day: 1, min_staff: 3, required_role: null }] as never, newId: () => 'i' + ++n })
    const fri = r.days.find(d => d.date === '2027-02-05')!, mine = r.shifts.filter(s => s.start_time.startsWith('2027-02-05'))
    expect(fri).toMatchObject({ status: 'open', open: '17:00', close: '02:00' }); expect(fri.needs!.map(x => x.hour)).toEqual([17, 18, 19, 20, 21, 22, 23, 24, 25])
    expect(fri.needs!.find(x => x.hour === 25)).toMatchObject({ people: 3, why: 'rule' }) // Saturday's 1 am rule is Friday night's
    expect(mine.some(s => s.end_time === '2027-02-06T02:00:00')).toBe(true); expect(r.gaps.filter(g => g.date === '2027-02-05')).toEqual([])
    expect(hoursNeeded(fri)).toBe(19)
    expect(hoursShown(['2027-02-05'], [], [{ date: '2027-02-05', hours: fri.needs!, closed: null, why: null }]).to).toBe(26)
    expect(hoursShown(['2027-02-05'], [], [{ date: '2027-02-05', hours: [{ hour: 9, people: 1, role: null }, { hour: 23, people: 1, role: null }], closed: null, why: null }]).to).toBe(24)
  })
  it('liquor licence hours are their own setting: a 2 am close sells no alcohol after the licence ends', () => {
    const licence = { mode: 'stop' as const, days: Array.from({ length: 7 }, () => ({ open: '10:00', close: '23:00' })), dates: {} }
    expect(openingStatus(bar, TZ, at(SAT, '23:30')).state).toBe('open'); expect(outsideHours(licence, TZ, at(SAT, '23:30'))).toContain('10 am to 11 pm')
    expect(readFileSync('src/lib/licence/alcohol.ts', 'utf8')).not.toMatch(/trading-hours|business_hours/)
  })
  it('every file that reads opening hours takes the meaning from the helper, or only passes the two times on', () => {
    const passes = ['lib/public/home-facts.ts', 'app/[slug]/locations/page.tsx', 'app/api/public/bookings/[business_id]/route.ts', 'app/api/settings/trading-hours/route.ts', 'app/api/onboarding/provision/route.ts', 'app/dashboard/bookings/types.ts', 'app/[slug]/menu/page.tsx', 'app/[slug]/cart/page.tsx', 'app/api/public/store/[slug]/route.ts', 'app/api/public/widget/chat/route.ts', 'app/menu/[slug]/page.tsx', 'app/menu/[slug]/[menu_key]/page.tsx', 'lib/trading-hours.ts', 'lib/trading-hours-widget.ts', 'lib/pos/till-fraud-watch-run.ts', 'lib/money/load.ts', 'lib/money/trading-day.ts', 'lib/staff/scheduler-load.ts', 'lib/aria/ask/business-context.ts', 'lib/aria/snapshot/business-snapshot.ts', 'types/database.types.ts', 'lib/undo/undo.ts' /* M90: says a change of hours back in words, and works nothing out from them */]
    const files: string[] = [], go = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (f !== 'evals') go(p) } else if (/\.tsx?$/.test(f) && !/\.test\./.test(f)) files.push(p) } }
    go('src')
    expect(files.filter(f => { const s = readFileSync(f, 'utf8'); return /\bclose_time\b/.test(s) && !/\b(daySpan|spanAt|lastNight|isOvernight)\b/.test(s) }).map(f => f.slice(4)).filter(f => !passes.includes(f))).toEqual([])
  })
})
