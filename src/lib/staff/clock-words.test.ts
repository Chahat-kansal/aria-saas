/**
 * TEAM-8 — one way to write a time, money with its comma, days that share a time said once, and menu words that fit.
 * MUTATIONS (each red): 24-hour times left in English; "10:45 pm" read as a time again; quoted words changed; days not joined; the comma dropped; no limit on the menu's size; the marks that keep an Arabic range in order taken off.
 */
import { describe, expect, it } from 'vitest'
import { LETTER, TAB_LEAST, tabCap, tabSize } from '@/components/staff-app/tab-size'
import { plainTimes, sayClock, sayTimes, shortClock, timesIn } from './clock-words'
import { dollars } from './dollars'
import { rosterDraft, sayParts } from './notices'
import { known, LANGS, say, sayAt } from './portal-words'

const week = (days: string[], a = '08:00', b = '16:06') => days.map(d => `${d}T${a}-${b}`)
describe('a time of day', () => {
  it('is am and pm in English, and one form in each other language', () => {
    expect(['08:00', '16:06', '12:00', '00:00', '00:30', '24:00'].map(t => sayClock('en', t))).toEqual(['8 am', '4:06 pm', '12 pm', 'midnight', '12:30 am', 'midnight'])
    expect(LANGS.map(l => sayTimes(l.code, '08:00', '16:06'))).toEqual(['8 am to 4:06 pm', '08:00–16:06', '08:00–16:06', '08:00–16:06', '\u20678:00 ص–4:06 م\u2069', '08:00–16:06']); expect([shortClock('en', '08:00'), shortClock('en', '16:06'), shortClock('vi', '16:06')]).toEqual(['8a', '4:06p', '16:06'])
    expect(sayAt('en', new Date(2026, 11, 26, 16, 6).toISOString(), new Date(2026, 11, 26, 18))).toBe('4:06 pm')
  })
  it('is put right inside a sentence of ours, old ones too, and never inside somebody’s own words', () => {
    expect(known('en', 'Your roster changed. Mon 4 Jan moved from 09:00–17:00 to 09:45–17:00.')).toBe('Your roster changed. Mon 4 Jan moved: now 9:45 am to 5 pm, was 9 am to 5 pm.')
    expect(timesIn('en', 'Late at 09:20. They said: “the 08:15 bus”')).toBe('Late at 9:20 am. They said: “the 08:15 bus”'); for (const l of ['en', 'ar', 'hi'] as const) { const once = known(l, 'finish 22:45 to 21:10'); expect(known(l, once)).toBe(once) }
    expect(plainTimes('Mon 4 Jan, 8 am to 4:06 pm; from 5 pm to midnight')).toBe('Mon 4 Jan, 08:00–16:06; from 17:00 to 00:00')
  })
})
describe('a roster notice', () => {
  it('says a shared time once', () => {
    expect(sayParts(week(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']))).toBe('Mon 28 Dec to Fri 1 Jan, 8 am to 4:06 pm')
    expect(sayParts([...week(['2026-12-28', '2026-12-30', '2026-12-31']), ...week(['2027-01-02'], '10:00', '14:00')])).toBe('Mon 28 Dec, Wed 30 Dec to Thu 31 Dec, 8 am to 4:06 pm; Sat 2 Jan, 10 am to 2 pm')
  })
  it('reads whole in every other language', () => {
    const d = rosterDraft('2026-12-28', ['28', '29', '30'].map(x => ({ start_time: `2026-12-${x}T08:00:00`, end_time: `2026-12-${x}T16:06:00` })).concat({ start_time: '2027-01-02T10:00:00', end_time: '2027-01-02T14:00:00' }), null, '2026-12-26T09:00')!
    expect(d.body).toContain('4 shifts: Mon 28 Dec to Wed 30 Dec, 8 am to 4:06 pm; Sat 2 Jan'); for (const l of ['zh', 'hi', 'ar', 'ne'] as const) expect(known(l, d.body), l).not.toMatch(/[A-Za-z]{2}/); expect(known('hi', d.body)).toContain('08:00–16:06')
    for (const l of ['zh', 'hi', 'ar', 'ne'] as const) expect(known(l, 'Your roster changed. Mon 4 Jan moved: now 9:45 am to 5 pm, was 9 am to 5 pm. Tue 5 Jan, 9 am to 5 pm moved to Thu 7 Jan, 10 am to 6 pm.'), l).not.toMatch(/[A-Za-z]{2}/)
  })
})
it('money has a comma for thousands', () => { expect([474685, 5, -123456, 100000000, 99999].map(dollars)).toEqual(['$4,746.85', '$0.05', '-$1,234.56', '$1,000,000.00', '$999.99']) })
it('the menu’s words never outgrow their share of the screen, in any language', () => {
  for (const { code } of LANGS) { const l = (['Home', 'Shifts', 'Hours', 'Wallet', 'Inbox', 'More'] as const).map(x => say(code, x)), longest = Math.max(...l.map(x => [...x].length)); expect(tabSize(l)).toContain(`${tabCap(l)}vw`); expect(tabCap(l) * longest * LETTER, code).toBeLessThanOrEqual(100 / 6); expect(TAB_LEAST).toBe(13) }
  expect(tabCap(['Home', 'Shifts', 'Hours', 'Wallet', 'Inbox', 'More']) * 3.84).toBeGreaterThan(17)
})
