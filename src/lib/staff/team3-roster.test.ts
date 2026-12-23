import { describe, expect, it } from 'vitest'

/**
 * TEAM-3 item 3 — the award rules behind the roster: the verified table, each person's own award minimum, the checks said in
 * sentences, and the scheduler taking its limits from the award.
 *
 * MUTATION CHECK (RUN-TEAM-3.md): making personFloor apply the junior percentage when the date of birth is missing turned
 * "nothing is lowered without proof" red.
 */
import { AWARD_RULES, breaksFor, effectiveRules, mealMinutesNeeded, personFloor } from './award-rules'
import { priceShiftPay } from './award-pay'
import { checkRoster, overtimeAhead, targetLine, type CheckShift } from './roster-check'
import { scheduleWeek, type ScheduleInput, type SchedulePerson } from './scheduler'
import type { HoursRow } from '@/lib/trading-hours'

describe('the award rules table (awards.fairwork.gov.au, read 23 Dec 2026)', () => {
  it('every award names its source, the version read and the clause for each rule', () => {
    for (const r of Object.values(AWARD_RULES)) {
      expect(r.source_url).toMatch(/^https:\/\/(awards|library)\.fairwork\.gov\.au\//)
      expect(r.read_on).toBe('2026-12-23')
      expect(r.current_to).toMatch(/^\d{4}-\d{2}-\d{2}/)
      for (const c of [r.min_engagement.clause, r.breaks.clause, r.rest_between_shifts.clause, r.max_ordinary_day.clause, r.roster_change_notice_days.clause]) expect(c.length).toBeGreaterThan(3)
    }
  })
  it('one award is used as it stands; several use whichever protects the employee most', () => {
    expect(effectiveRules(['retail'])).toMatchObject({ confirmed: true, rest_hours: 12, min_engagement: { casual: 3, part_time: 3 }, max_ordinary_day: { ft_pt: 9 }, roster_change_notice_days: 7 })
    const cafe = effectiveRules(['restaurant', 'hospitality'])
    expect(cafe).toMatchObject({ confirmed: false, rest_hours: 10, min_engagement: { casual: 2, part_time: 3 }, max_ordinary_day: { ft_pt: 11.5, casual: 12 } })
    expect(effectiveRules([]).rest_hours).toBe(12)             // unknown business type: the strictest of all four
    expect(effectiveRules([]).max_ordinary_day.ft_pt).toBe(9)
  })
  it('a rule Aria could not read is said, never filled in', () => {
    const ff = effectiveRules(['fast_food'])
    expect(ff.rest_hours).toBeNull()
    expect(ff.roster_change_notice_days).toBeNull()
    expect(ff.unknown.join(' ')).toMatch(/Rest between shifts under the Fast Food Award was not found/)
    expect(ff.unknown.join(' ')).toMatch(/1 December 2026/)
    expect(AWARD_RULES.fast_food.junior).toBeNull()
  })
  it('meal breaks follow each award’s own table', () => {
    expect(mealMinutesNeeded(['retail'], 5)).toBe(0)           // retail: MORE than 5 hours
    expect(mealMinutesNeeded(['retail'], 5.25)).toBe(30)
    expect(mealMinutesNeeded(['retail'], 10)).toBe(60)         // two meal breaks at 10 hours
    expect(mealMinutesNeeded(['restaurant'], 5)).toBe(30)      // restaurant: 5 hours or more
    expect(mealMinutesNeeded(['hospitality'], 6)).toBe(0)      // hospitality: more than 6
    expect(mealMinutesNeeded(['hospitality'], 6.5)).toBe(30)
    expect(mealMinutesNeeded(['restaurant', 'hospitality'], 5)).toBe(30)   // not confirmed: the stricter
    expect(breaksFor(AWARD_RULES.retail, 7)).toMatchObject({ rest_breaks: 2, meal_breaks: 1 })
    expect(breaksFor(AWARD_RULES.retail, 3.5)).toBeNull()
  })
})

describe('each person’s own award minimum', () => {
  const p = (over: Record<string, unknown> = {}) => ({ employment_type: 'casual', date_of_birth: '2009-06-01', start_date: '2026-01-10', award_classification: 'Level 1', serves_alcohol: null, ...over })
  it('retail juniors: the 1 December 2026 table, levels 1 to 3 only', () => {
    expect(personFloor(p(), ['retail'], '2026-12-23').floor.retail).toBe(16.69)                                   // 17: 60% of $27.81
    expect(personFloor(p({ date_of_birth: '2011-01-01' }), ['retail'], '2026-12-23').floor.retail).toBe(12.51)    // under 16: 45%
    expect(personFloor(p({ date_of_birth: '2008-06-01', start_date: '2026-09-01' }), ['retail'], '2026-12-23').floor.retail).toBe(19.47)   // 18, under 6 months: 70%
    expect(personFloor(p({ date_of_birth: '2008-06-01', start_date: '2025-01-01' }), ['retail'], '2026-12-23').floor.retail).toBe(20.86)   // 18, over 6 months: 75%
    expect(personFloor(p({ date_of_birth: '2008-06-01', start_date: null }), ['retail'], '2026-12-23').floor.retail).toBe(20.86)           // start unknown: the higher
    expect(personFloor(p({ date_of_birth: '2006-06-01', start_date: '2025-01-01' }), ['retail'], '2026-12-23').floor.retail).toBe(27.81)   // 20, over 6 months: adult
    const l4 = personFloor(p({ award_classification: 'Level 4' }), ['retail'], '2026-12-23')
    expect(l4.floor.retail).toBe(29.45)
    expect(l4.notes.join(' ')).toMatch(/Junior rates do not apply to Retail Employee Level 4/)
  })
  it('nothing is lowered without proof', () => {
    const noDob = personFloor(p({ date_of_birth: null }), ['retail'], '2026-12-23')
    expect(noDob.floor.retail).toBe(27.81)
    expect(noDob.notes.join(' ')).toMatch(/Date of birth is not recorded/)
    const noLevel = personFloor(p({ award_classification: null }), ['retail'], '2026-12-23')
    expect(noLevel.floor.retail).toBeUndefined()               // the engine keeps its own floor: the lowest adult level
    expect(noLevel.notes.join(' ')).toMatch(/Classification level is not set/)
    expect(personFloor(p(), ['retail'], '2027-07-01').floor.retail).toBe(27.81)   // the table read ends 30 June 2027
    expect(personFloor(p(), ['fast_food'], '2026-12-23').floor.fast_food).toBe(27.81)   // table not readable: adult rate
  })
  it('hospitality and restaurant: a junior who serves alcohol, or might, is paid as an adult', () => {
    const h = (serves: boolean | null) => personFloor(p({ date_of_birth: '2008-06-01', serves_alcohol: serves }), ['restaurant', 'hospitality'], '2026-12-23')
    expect(h(null).floor).toEqual({ restaurant: 26.44, hospitality: 26.44 })
    expect(h(null).notes.join(' ')).toMatch(/serves alcohol is paid the adult rate/)
    expect(h(true).floor.restaurant).toBe(26.44)
    expect(h(false).floor).toEqual({ restaurant: 18.51, hospitality: 18.51 })   // 18: 70% of Level 1 $26.44
  })
  it('the pay engine uses that minimum, and still never goes under it', () => {
    const shift = { start: '2026-12-22T09:00:00', end: '2026-12-22T13:00:00', employmentType: 'casual', awards: ['retail' as const], state: 'VIC' as const }
    // A 17-year-old casual on $21.00: above the junior minimum (60% of $27.81 × 1.25 = $20.86), so paid what is on file.
    const junior = priceShiftPay({ ...shift, rateCents: 2100, floor: { retail: 16.69 } })
    expect(junior.cents).toBe(8400)
    expect(junior.flags).not.toContain('award_floor_applied')
    // Without a proven junior rate the same person is lifted to the adult casual minimum, and flagged.
    const adult = priceShiftPay({ ...shift, rateCents: 2100 })
    expect(adult.cents).toBe(Math.round(4 * 2781 * 1.25))
    expect(adult.flags).toContain('award_floor_applied')
    // A Level 4 adult stored at the Level 1 rate is lifted to Level 4.
    expect(priceShiftPay({ ...shift, employmentType: 'full_time', rateCents: 2781, floor: { retail: 29.45 } }).cents).toBe(4 * 2945)
  })
  it('a shift under the award minimum is paid up to it, and a missed meal break adds the award’s extra', () => {
    const short = priceShiftPay({ start: '2026-12-22T09:00:00', end: '2026-12-22T11:00:00', rateCents: 3500, employmentType: 'casual', awards: ['retail'], state: 'VIC', minEngagementHours: 3 })
    expect(short.cents).toBe(3 * 3500)
    expect(short.topup_hours).toBe(1)
    expect(short.paid_hours).toBe(2)
    expect(short.flags).toContain('min_engagement_topup')
    const noMeal = { start: '2026-12-22T09:00:00', end: '2026-12-22T16:00:00', rateCents: 3200, employmentType: 'full_time', awards: ['hospitality' as const], state: 'VIC' as const }
    const plain = priceShiftPay(noMeal), extra = priceShiftPay({ ...noMeal, missedMeal: { pct: 0.5, afterHours: 6 } })
    expect(extra.cents - plain.cents).toBe(1600)               // 50% of $32.00 for the seventh hour
    expect(extra.missed_meal_cents).toBe(1600)
    expect(priceShiftPay({ ...noMeal, end: '2026-12-22T14:00:00', missedMeal: { pct: 0.5, afterHours: 6 } }).flags).not.toContain('missed_meal_extra')
  })
})

describe('the roster, checked in sentences', () => {
  const people = [
    { id: 'sam', name: 'Sam Ortiz', employment_type: 'part_time', date_of_birth: null },
    { id: 'kit', name: 'Kit Lane', employment_type: 'casual', date_of_birth: '2010-03-01', lapsed: [{ name: 'RSA', expiry: '2026-12-20' }] },
  ]
  const sh = (id: string, who: string, day: string, from: string, to: string, brk = 0, told?: string | null): CheckShift => ({ id, staff_member_id: who, start_time: `2026-12-${day}T${from}:00`, end_time: `2026-12-${day}T${to}:00`, break_minutes: brk, told })
  const run = (shifts: CheckShift[], over: Partial<Parameters<typeof checkRoster>[0]> = {}) => checkRoster({ weekStart: '2026-12-21', today: '2026-12-14', shifts, people, awards: ['retail'], published: false, ...over })
  it('a clean week says nothing', () => {
    expect(run([sh('a', 'sam', '21', '09:00', '15:00', 30), sh('b', 'sam', '22', '09:00', '15:00', 30)])).toEqual([])
  })
  it('rest, shortest shift, daily hours, meal break', () => {
    const b = run([sh('a', 'sam', '25', '14:00', '22:30', 30), sh('b', 'sam', '26', '07:00', '09:00'), sh('c', 'sam', '23', '06:00', '17:00', 30), sh('d', 'sam', '21', '09:00', '16:00')])
    expect(b.map(x => x.text)).toEqual(expect.arrayContaining([
      'Sam Ortiz finishes at 10:30 pm on Fri 25 Dec and starts at 7 am on Sat 26 Dec: 8.5 hours off. The Retail Award asks for 12.',
      'Sam Ortiz’s Sat 26 Dec shift is 2 hours. The shortest shift for a part-timer under the Retail Award is 3 hours, so 3 are paid.',
      'Sam Ortiz’s Wed 23 Dec shift is 10.5 hours. Ordinary hours stop at 9 a day under the Retail Award; the rest is overtime.',
      'Sam Ortiz’s Mon 21 Dec shift is 7 hours with no break. A shift that long needs an unpaid meal break of at least 30 minutes under the Retail Award.',
    ]))
    expect(b.find(x => x.kind === 'rest')!.level).toBe('breach')
  })
  it('rest reaches across the weekend into the weeks either side', () => {
    const b = run([sh('a', 'sam', '21', '06:00', '10:00')], { near: [{ id: 'z', staff_member_id: 'sam', start_time: '2026-12-20T15:00:00', end_time: '2026-12-20T22:00:00', break_minutes: 30 }] })
    expect(b.map(x => x.kind)).toEqual(['rest'])
  })
  it('the 38th hour is named before it is worked', () => {
    const week = ['21', '22', '23', '24', '25'].map((d, i) => sh('s' + i, 'sam', d, '08:00', '16:30', 30))
    const b = run(week)
    expect(b.filter(x => x.kind === 'week_hours').map(x => x.text)).toEqual(['Sam Ortiz passes 38 hours on Fri 25 Dec (40 hours by the end of that shift). Hours over 38 a week are overtime.'])
    expect(overtimeAhead([{ id: 'sam', name: 'Sam Ortiz' }], { sam: 32 }, [week[4]])[0].text).toBe('Sam Ortiz passes 38 hours on Fri 25 Dec: 32 hours so far and 8 hours rostered. 2 hours of it would be overtime.')
    expect(overtimeAhead([{ id: 'sam', name: 'Sam Ortiz' }], { sam: 20 }, [week[4]])).toEqual([])
  })
  it('leave, a lapsed certificate, and an under-18 are each said once', () => {
    const b = run([sh('a', 'kit', '22', '10:00', '14:00'), sh('b', 'kit', '23', '10:00', '14:00')], { leave: [{ staff_id: 'kit', start_date: '2026-12-22', end_date: '2026-12-22' }] })
    expect(b.map(x => x.text)).toEqual([
      'Kit Lane is on approved leave on Tue 22 Dec and is rostered.',
      'Kit Lane’s RSA ran out on Sun 20 Dec. They are on 2 shifts after that.',
      'Kit Lane is 16. Hours and times for under-18s are set by state law, and Aria does not check them.',
    ])
    expect(b[2].level).toBe('check')
  })
  it('a published week changed inside the notice period is called out; an unchanged one is not', () => {
    const kept = sh('a', 'sam', '22', '09:00', '13:00', 0, '2026-12-22T09:00:00|2026-12-22T13:00:00')
    const moved = sh('b', 'sam', '23', '10:00', '14:00', 0, '2026-12-23T09:00:00|2026-12-23T13:00:00')
    const fresh = sh('c', 'kit', '23', '10:00', '14:00', 0, null)
    const b = run([kept, moved, fresh], { published: true, today: '2026-12-20', people: [people[0], { ...people[1], date_of_birth: null, lapsed: [] }] })
    expect(b.map(x => x.text)).toEqual([
      'Sam Ortiz’s Wed 23 Dec shift is changed with 3 days’ notice. The Retail Award asks for 7 days’ notice of a roster change unless they agree.',
      'Kit Lane’s Wed 23 Dec shift is new with 3 days’ notice. They are casual, so make sure they have agreed.',
    ])
    expect(run([moved], { published: false, today: '2026-12-20' })).toEqual([])   // a draft: nobody has been told anything yet
    expect(run([moved], { published: true, today: '2026-12-10' })).toEqual([])    // 13 days ahead
  })
  it('an unconfirmed award is checked at the strictest and says so; an unread rule is listed as not checked', () => {
    const b = run([sh('a', 'kit', '22', '10:00', '12:30')], { awards: ['restaurant', 'hospitality'], people: [{ ...people[1], date_of_birth: null, lapsed: [] }] })
    expect(b.map(x => x.kind)).toEqual(['not_checked'])                           // 2.5 h is fine for a casual under both (minimum 2)
    expect(b[0].text).toMatch(/not confirmed, so this was checked against the strictest of: Restaurant Award or Hospitality Award/)
    expect(run([], { awards: ['fast_food'] }).map(x => x.text).join(' ')).toMatch(/Rest between shifts under the Fast Food Award was not found/)
  })
  it('the wage target is a sentence, and unknown stays unknown', () => {
    expect(targetLine(30, 345000, 10000, 0)).toMatchObject({ pct: 34.5, over: true, text: 'Wages would be 34.5% of forecast sales, over your 30% target by about $450.' })
    expect(targetLine(30, 250000, 10000, 2).text).toBe('Wages would be 25% of forecast sales, inside your 30% target. 2 shifts have no pay rate and are left out.')
    expect(targetLine(30, null, 10000, 3)).toMatchObject({ pct: null, over: null })
    expect(targetLine(30, 250000, null, 0).text).toMatch(/no sales forecast/)
    expect(targetLine(null, 250000, 10000, 0).text).toMatch(/Set a target/)
  })
})

describe('the one scheduler, with the award’s limits', () => {
  const team: SchedulePerson[] = ['Ana', 'Ben', 'Cas', 'Dee', 'Eli', 'Fay'].map(x => ({ id: x.toLowerCase(), name: x, employment_type: 'casual', position: 'Barista' }))
  const hours: HoursRow[] = [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, open_time: '07:00', close_time: '21:00', is_closed: false }))
  const busy = { byDowHour: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, Object.fromEntries(Array.from({ length: 14 }, (_, i) => [7 + i, 300]))])), tradedDays: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, 4])) }
  let n = 0
  const base = (over: Partial<ScheduleInput> = {}): ScheduleInput => ({ weekStart: '2027-02-01', timezone: 'Australia/Melbourne', state: 'VIC', awards: ['retail'], staff: team, hours, unavailable: [], leave: [], sales: busy, newId: () => 'id-' + ++n, ...over })
  const retail = { restHours: 12, maxOrdinaryDayHours: 9, minShiftHours: 3, mealMinutes: (onSite: number) => mealMinutesNeeded(['retail'], (onSite - 30) / 60) }
  it('no drafted shift passes the award’s daily hours, and long ones carry the award’s meal break', () => {
    const r = scheduleWeek(base({ limits: retail }))
    expect(r.shifts.length).toBeGreaterThan(0)
    for (const s of r.shifts) {
      expect(s.hours).toBeLessThanOrEqual(9)
      const site = (Date.parse(s.end_time + 'Z') - Date.parse(s.start_time + 'Z')) / 3_600_000
      expect(site).toBeGreaterThanOrEqual(3)
      if (site - s.break_minutes / 60 > 5) expect(s.break_minutes).toBeGreaterThanOrEqual(30)
    }
    const asCheck = r.shifts.map(s => ({ id: s.id, staff_member_id: s.staff_member_id, start_time: s.start_time, end_time: s.end_time, break_minutes: s.break_minutes }))
    const found = checkRoster({ weekStart: '2027-02-01', today: '2027-01-20', shifts: asCheck, people: team.map(t => ({ id: t.id, name: t.name, employment_type: 'casual', date_of_birth: null })), awards: ['retail'], published: false })
    expect(found.filter(b => b.kind !== 'week_hours')).toEqual([])                // what it builds passes its own check
  })
  it('the owner’s wage target sets how many people an hour of sales carries', () => {
    const plain = scheduleWeek(base()), tight = scheduleWeek(base({ limits: { labourTargetPct: 20, avgHourCents: 3500 } })), loose = scheduleWeek(base({ limits: { labourTargetPct: 40, avgHourCents: 3500 } }))
    expect(plain.reasoning).toContain('one person for every $150 an hour')
    expect(tight.reasoning).toContain('one person for every $175 an hour')        // $35 ÷ 20%
    expect(tight.reasoning).toContain('your 20% wage target at an average of $35.00 an hour')
    expect(loose.reasoning).toContain('one person for every $88 an hour')
    expect(loose.days[0].recommended_staff).toBeGreaterThan(tight.days[0].recommended_staff)
    expect(scheduleWeek(base({ limits: { labourTargetPct: 20, avgHourCents: null } })).warnings.join(' ')).toMatch(/20% wage target was not used: no pay rates are on file/)
  })
  it('with no limits passed it behaves exactly as before', () => {
    n = 0; const a = scheduleWeek(base({ awards: ['restaurant'] }))
    n = 0; const b = scheduleWeek(base({ awards: ['restaurant'], limits: {} }))
    expect(b.shifts).toEqual(a.shifts)
  })
})
