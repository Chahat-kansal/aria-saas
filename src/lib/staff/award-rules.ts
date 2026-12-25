/**
 * TEAM-3 — the award rules that are not pay tables: minimum shift, breaks, rest between shifts, daily hours, roster-change
 * notice, classification rates and junior percentages. The companion to award-pay.ts, and the ONLY place roster and timesheet
 * checks may take such a rule from.
 *
 * Every figure was read from the award text on awards.fairwork.gov.au (Fast Food: library.fairwork.gov.au) on 23 Dec 2026,
 * clause beside it. Roster-change notice was read again on 25 Dec 2026 and is unchanged: 7 days, or sooner if both agree. Retail (MA000004,
 * amendments to 10 Dec 2025): cl. 10.10(a) part-time pattern, 7 days in writing, 48 hours in an emergency; cl. 15.9(e) lasting change, 7 days in
 * writing, 14 in all if they disagree. Restaurant (MA000119, to 27 Aug 2024): cl. 15.3(d). Hospitality (MA000009, to 27 Aug 2024): cl. 15.5(d)
 * and 15.6(a). null = not found in the text read, so the rule is NOT checked and the screen says so. Where more than
 * one award may cover the business, a check uses the strictest of them and says the award is not confirmed.
 *
 * NOT IN HERE, AND SAID ON SCREEN: under-18 and school-age working hours (state and territory law, not read); split shifts;
 * span of hours; agreements between an employer and an employee that vary these (a 10-hour rest by agreement in retail).
 */
import type { VerifiedAwardKind } from './award-pay'

export interface BreakRow {
  /** Applies when hours worked are at least `from`… */
  from: number
  /** …and `from_inclusive` false means strictly more than `from`. */
  from_inclusive: boolean
  /** Unpaid meal breaks the employee must be given, and the shortest each may be (minutes). */
  meal_breaks: number
  meal_min: number
  /** Paid rest breaks and their length (minutes). */
  rest_breaks: number
  rest_min: number
}

export interface AwardRules {
  kind: VerifiedAwardKind
  code: string
  name: string
  source_url: string
  current_to: string
  read_on: string
  /** Set when the copy read was older than the award's latest variation: rules are shown with "check". */
  older_copy: string | null
  min_engagement: { casual: number | null; part_time: number | null; clause: string }
  breaks: { rows: BreakRow[]; max_without_meal_hours: number | null; clause: string }
  /** Extra pay when a meal break is not given: `pct` of the ordinary hourly rate from `after_hours` until the break or the end of the shift. */
  missed_meal: { pct: number; after_hours: number; clause: string } | null
  rest_between_shifts: { hours: number | null; casuals: boolean | null; clause: string }
  max_ordinary_day: { ft_pt: number | null; casual: number | null; clause: string }
  roster_change_notice_days: { days: number | null; clause: string }
  /** Adult minimum hourly rate by classification, dollars. */
  classifications: Array<{ id: string; label: string; hourly: number }>
  junior: {
    /** Classification ids the junior table applies to; null = all. */
    levels: string[] | null
    /** age = the oldest age the row covers (15 = "under 16"). pct_new applies while employed 6 months or less, where the award splits. */
    rows: Array<{ age: number; pct: number; pct_new?: number }>
    period: string | null
    /** The last date this table applies. After it the adult rate is used until the next table is read. */
    valid_to: string | null
    /** True when the award pays a junior serving alcohol the adult rate. */
    adult_if_liquor: boolean
    clause: string
  } | null
  notes: string[]
}

const READ_ON = '2026-12-23'
const HOSPO_CLASS = [
  { id: 'intro', label: 'Introductory level', hourly: 25.74 }, { id: '1', label: 'Level 1', hourly: 26.44 }, { id: '2', label: 'Level 2', hourly: 27.08 },
  { id: '3', label: 'Level 3', hourly: 27.97 }, { id: '4', label: 'Level 4', hourly: 29.45 }, { id: '5', label: 'Level 5', hourly: 31.30 }, { id: '6', label: 'Level 6', hourly: 32.13 },
]
const HOSPO_JUNIOR = [{ age: 16, pct: 0.5 }, { age: 17, pct: 0.6 }, { age: 18, pct: 0.7 }, { age: 19, pct: 0.85 }, { age: 20, pct: 1 }]

export const AWARD_RULES: Readonly<Record<VerifiedAwardKind, AwardRules>> = {
  retail: {
    kind: 'retail', code: 'MA000004', name: 'General Retail Industry Award 2020', source_url: 'https://awards.fairwork.gov.au/MA000004.html',
    current_to: '2026-12-01 (PR813655)', read_on: READ_ON, older_copy: null,
    min_engagement: { casual: 3, part_time: 3, clause: 'cl. 11.2 (casual), cl. 10.9 (part-time)' },
    breaks: {
      clause: 'cl. 16.2 Table 3, cl. 16.5(c)', max_without_meal_hours: 5,
      rows: [
        { from: 4, from_inclusive: true, meal_breaks: 0, meal_min: 0, rest_breaks: 1, rest_min: 10 },
        { from: 5, from_inclusive: false, meal_breaks: 1, meal_min: 30, rest_breaks: 1, rest_min: 10 },
        { from: 7, from_inclusive: true, meal_breaks: 1, meal_min: 30, rest_breaks: 2, rest_min: 10 },
        { from: 10, from_inclusive: true, meal_breaks: 2, meal_min: 30, rest_breaks: 2, rest_min: 10 },
      ],
    },
    missed_meal: null,
    rest_between_shifts: { hours: 12, casuals: null, clause: 'cl. 16.6(a); 10 hours by agreement, cl. 16.6(d); 200% until the break if not given, cl. 16.6(b)' },
    max_ordinary_day: { ft_pt: 9, casual: 9, clause: 'cl. 15.4 (up to 11 on one day a week, cl. 15.5)' },
    roster_change_notice_days: { days: 7, clause: 'cl. 10.10(a) part-time, cl. 15.9(e) full-time' },
    classifications: [27.81, 28.45, 28.89, 29.45, 30.66, 31.11, 32.67, 33.99].map((hourly, i) => ({ id: String(i + 1), label: `Retail Employee Level ${i + 1}`, hourly })),
    junior: {
      levels: ['1', '2', '3'], period: '1 December 2026 to 30 June 2027', valid_to: '2027-06-30', adult_if_liquor: false, clause: 'cl. 17.2 Table 5',
      rows: [{ age: 15, pct: 0.45 }, { age: 16, pct: 0.5 }, { age: 17, pct: 0.6 }, { age: 18, pct: 0.75, pct_new: 0.7 }, { age: 19, pct: 0.85, pct_new: 0.8 }, { age: 20, pct: 1, pct_new: 0.9 }],
    },
    notes: ['A full-time school student may be engaged for 1.5 hours between 3 pm and 6.30 pm on a school day with a parent’s agreement (cl. 11.3). Aria does not apply this.'],
  },
  hospitality: {
    kind: 'hospitality', code: 'MA000009', name: 'Hospitality Industry (General) Award 2020', source_url: 'https://awards.fairwork.gov.au/MA000009.html',
    current_to: '2026-07-01 (PR799280, PR799290, PR799447)', read_on: READ_ON, older_copy: null,
    min_engagement: { casual: 2, part_time: 3, clause: 'cl. 11.3 (casual), cl. 15.2(a) (part-time)' },
    breaks: {
      clause: 'cl. 16.2 Table 2', max_without_meal_hours: 6,
      rows: [
        { from: 6, from_inclusive: false, meal_breaks: 1, meal_min: 30, rest_breaks: 0, rest_min: 0 },
        { from: 8, from_inclusive: false, meal_breaks: 1, meal_min: 30, rest_breaks: 1, rest_min: 20 },
        { from: 10, from_inclusive: false, meal_breaks: 1, meal_min: 30, rest_breaks: 2, rest_min: 20 },
      ],
    },
    missed_meal: { pct: 0.5, after_hours: 6, clause: 'cl. 16.5–16.6' },
    rest_between_shifts: { hours: 10, casuals: null, clause: 'cl. 15.5(e); 8 hours on a roster changeover' },
    max_ordinary_day: { ft_pt: 11.5, casual: 12, clause: 'cl. 15.1(c), 15.2(b), 11.2(a)' },
    roster_change_notice_days: { days: 7, clause: 'cl. 15.5(d)' },
    classifications: HOSPO_CLASS,
    junior: { levels: null, rows: HOSPO_JUNIOR, period: null, valid_to: null, adult_if_liquor: true, clause: 'cl. 18.4 Table 5; cl. 13.5 (liquor service)' },
    notes: ['On a shift of more than 5 and up to 6 hours an employee may ask in writing for an unpaid meal break of up to 30 minutes (cl. 16.4).'],
  },
  restaurant: {
    kind: 'restaurant', code: 'MA000119', name: 'Restaurant Industry Award 2020', source_url: 'https://awards.fairwork.gov.au/MA000119.html',
    current_to: '2026-07-01', read_on: READ_ON, older_copy: null,
    min_engagement: { casual: 2, part_time: 3, clause: 'cl. 11.3 (casual), cl. 10.7(b) (part-time)' },
    breaks: {
      clause: 'cl. 16.2 Table 2', max_without_meal_hours: 6,
      rows: [
        { from: 5, from_inclusive: true, meal_breaks: 1, meal_min: 30, rest_breaks: 0, rest_min: 0 },
        { from: 10, from_inclusive: false, meal_breaks: 1, meal_min: 30, rest_breaks: 2, rest_min: 20 },
      ],
    },
    missed_meal: { pct: 0.5, after_hours: 6, clause: 'cl. 16.5–16.6' },
    rest_between_shifts: { hours: 10, casuals: false, clause: 'cl. 15.1(e); 8 hours on a roster changeover' },
    max_ordinary_day: { ft_pt: 11.5, casual: 12, clause: 'cl. 15.1(b), 11.2(a)' },
    roster_change_notice_days: { days: 7, clause: 'cl. 15.3(d)' },
    classifications: HOSPO_CLASS,
    junior: { levels: null, rows: HOSPO_JUNIOR, period: null, valid_to: null, adult_if_liquor: true, clause: 'cl. 18.2(a) Table 4; cl. 13.5 (liquor service)' },
    notes: [],
  },
  fast_food: {
    kind: 'fast_food', code: 'MA000003', name: 'Fast Food Industry Award 2010', source_url: 'https://library.fairwork.gov.au/award/?krn=MA000003',
    current_to: '2026-07-01 (PR799280, PR799284, PR799442)', read_on: READ_ON,
    older_copy: 'The copy read was current to 1 July 2026. The award was varied again on 1 December 2026 (PR813654) and that version was not seen.',
    min_engagement: { casual: 3, part_time: 3, clause: 'cl. 11.3 (casual), cl. 10.2 (part-time)' },
    breaks: {
      clause: 'cl. 14.1 Table 2, cl. 14.5(c)', max_without_meal_hours: 5,
      rows: [
        { from: 4, from_inclusive: true, meal_breaks: 0, meal_min: 0, rest_breaks: 1, rest_min: 10 },
        { from: 5, from_inclusive: true, meal_breaks: 1, meal_min: 30, rest_breaks: 1, rest_min: 10 },
        { from: 9, from_inclusive: true, meal_breaks: 1, meal_min: 30, rest_breaks: 2, rest_min: 10 },
      ],
    },
    missed_meal: null,
    rest_between_shifts: { hours: null, casuals: null, clause: 'not found in the text read' },
    max_ordinary_day: { ft_pt: 11, casual: 11, clause: 'cl. 13.5' },
    roster_change_notice_days: { days: null, clause: 'not found in the text read' },
    classifications: [{ id: '1', label: 'Fast Food Employee Level 1', hourly: 27.81 }, { id: '2', label: 'Fast Food Employee Level 2', hourly: 29.45 }, { id: '3', label: 'Fast Food Employee Level 3', hourly: 30.27 }],
    // Level 3 is $29.91 in charge of one or no person and $30.27 in charge of two or more; who they supervise is not recorded, so the higher is the floor.
    // The junior table read (40% to 90%, cl. 15.2 Table 4) predates the 1 December 2026 variation, so it is not used.
    junior: null,
    notes: ['Junior rates are not applied for this award: the table Aria could read is older than the award’s latest change.'],
  },
}

export interface EffectiveRules {
  awards: VerifiedAwardKind[]
  confirmed: boolean
  /** Hours; the strictest across the candidate awards. null = no candidate states it (not checked). */
  min_engagement: { casual: number | null; part_time: number | null }
  rest_hours: number | null
  max_ordinary_day: { ft_pt: number | null; casual: number | null }
  roster_change_notice_days: number | null
  /** What could not be checked, in words. */
  unknown: string[]
  names: string
}

const strict = (vals: Array<number | null>, pick: 'max' | 'min'): number | null => {
  const known = vals.filter((v): v is number => v != null)
  return known.length ? (pick === 'max' ? Math.max(...known) : Math.min(...known)) : null
}
const shortName = (r: AwardRules) => r.name.replace(/ Industry| \(General\)| Award \d{4}/g, '').replace('General Retail', 'Retail') + ' Award'

/** The rules to check against: with several candidate awards, the one that protects the employee most. */
export function effectiveRules(awards: VerifiedAwardKind[]): EffectiveRules {
  const kinds = awards.length ? awards : (Object.keys(AWARD_RULES) as VerifiedAwardKind[])
  const rs = kinds.map(k => AWARD_RULES[k])
  const unknown: string[] = []
  for (const r of rs) {
    if (r.rest_between_shifts.hours == null) unknown.push(`Rest between shifts under the ${shortName(r)} was not found in the text Aria read, so it is not checked.`)
    if (r.roster_change_notice_days.days == null) unknown.push(`Notice for changing a roster under the ${shortName(r)} was not found in the text Aria read, so it is not checked.`)
    if (r.older_copy) unknown.push(`${shortName(r)}: ${r.older_copy} Check these rules yourself.`)
  }
  return {
    awards: kinds, confirmed: kinds.length === 1,
    min_engagement: { casual: strict(rs.map(r => r.min_engagement.casual), 'max'), part_time: strict(rs.map(r => r.min_engagement.part_time), 'max') },
    rest_hours: strict(rs.map(r => r.rest_between_shifts.hours), 'max'),
    max_ordinary_day: { ft_pt: strict(rs.map(r => r.max_ordinary_day.ft_pt), 'min'), casual: strict(rs.map(r => r.max_ordinary_day.casual), 'min') },
    roster_change_notice_days: strict(rs.map(r => r.roster_change_notice_days.days), 'max'),
    unknown, names: rs.map(shortName).join(' or '),
  }
}

/** The breaks one award asks for on a shift of `hours` worked. */
export function breaksFor(rules: AwardRules, hours: number): BreakRow | null {
  let hit: BreakRow | null = null
  for (const r of rules.breaks.rows) if (r.from_inclusive ? hours >= r.from - 1e-9 : hours > r.from + 1e-9) hit = r
  return hit
}
/** Unpaid meal-break minutes a shift needs: the most any candidate award asks for. */
/** Award rates change each year from 1 July. A sentence once a 1 July has passed since the awards were read, or null. */
export function ratesStale(today: string, awards: VerifiedAwardKind[] = []): string | null {
  const read = [...(awards.length ? awards : Object.keys(AWARD_RULES) as VerifiedAwardKind[])].map(k => AWARD_RULES[k].read_on).sort()[0], july = today.slice(5) >= '07-01' ? `${today.slice(0, 4)}-07-01` : `${Number(today.slice(0, 4)) - 1}-07-01`
  return read < july ? `Aria last read the award rates on ${read.split('-').reverse().join('/')}, before the yearly change on 1 July ${july.slice(0, 4)}. Check pay rates with Fair Work before you rely on a cost or a pay run.` : null
}

export function mealMinutesNeeded(awards: VerifiedAwardKind[], hours: number): number {
  const kinds = awards.length ? awards : (Object.keys(AWARD_RULES) as VerifiedAwardKind[])
  return Math.max(0, ...kinds.map(k => { const b = breaksFor(AWARD_RULES[k], hours); return b ? b.meal_breaks * b.meal_min : 0 }))
}

export interface PayPerson { employment_type: string | null; date_of_birth: string | null; start_date: string | null; award_classification: string | null; serves_alcohol?: boolean | null; /** TEAM-7 — the weekly hours agreed with them, when on file. */ week_hours?: number | null }
export interface PersonFloor {
  /** Lowest ordinary hourly rate the award allows this person, dollars, per candidate award. Missing = the engine's own floor (lowest adult classification). */
  floor: Partial<Record<VerifiedAwardKind, number>>
  /** What was applied or could not be, in words, for the screen. */
  notes: string[]
  age: number | null
}

export function ageOn(dob: string | null | undefined, date: string): number | null {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return null
  const y = Number(date.slice(0, 4)) - Number(dob.slice(0, 4))
  return date.slice(5, 10) < dob.slice(5, 10) ? y - 1 : y
}
/** "Level 2", "2", "Retail Employee Level 2", "introductory" → the award's classification id, or null. */
export function classificationOf(rules: AwardRules, raw: string | null | undefined): { id: string; label: string; hourly: number } | null {
  const t = String(raw ?? '').trim().toLowerCase()
  if (!t) return null
  if (/intro/.test(t)) return rules.classifications.find(c => c.id === 'intro') ?? null
  const n = t.match(/(\d+)/)?.[1]
  return n ? rules.classifications.find(c => c.id === n) ?? null : null
}

/**
 * The award floor for one person on one date. NEVER lower than the adult rate unless everything needed is known: a date of
 * birth, a classification the junior table covers, and (hospitality, restaurant) that they do not serve alcohol. Anything
 * missing keeps the adult rate and says what to enter.
 */
export function personFloor(p: PayPerson, awards: VerifiedAwardKind[], date: string): PersonFloor {
  const kinds = awards.length ? awards : (Object.keys(AWARD_RULES) as VerifiedAwardKind[])
  const age = ageOn(p.date_of_birth, date), notes = new Set<string>(), floor: Partial<Record<VerifiedAwardKind, number>> = {}
  const months = p.start_date ? (Date.parse(date + 'T00:00:00Z') - Date.parse(p.start_date + 'T00:00:00Z')) / (30.4375 * 86_400_000) : null
  for (const k of kinds) {
    const r = AWARD_RULES[k], cls = classificationOf(r, p.award_classification)
    if (!cls) { if (kinds.length === 1) notes.add(`Classification level is not set, so the lowest adult level of the ${shortName(r)} is used as the minimum.`); continue }
    let rate = cls.hourly
    if (age != null && age < 21) {
      const row = r.junior?.rows.find(x => age <= x.age)
      if (!r.junior) notes.add(`Junior rates under the ${shortName(r)} are not applied: Aria could not read the current table. The adult rate is used.`)
      else if (r.junior.valid_to && date > r.junior.valid_to) notes.add(`The junior table Aria read for the ${shortName(r)} ended on ${r.junior.valid_to}. The adult rate is used until the new one is read.`)
      else if (r.junior.levels && !r.junior.levels.includes(cls.id)) notes.add(`Junior rates do not apply to ${cls.label}: the adult rate is used.`)
      else if (r.junior.adult_if_liquor && p.serves_alcohol !== false) notes.add('Under 21: a junior who serves alcohol is paid the adult rate. Say on their profile that they do not serve alcohol to use the junior rate.')
      else if (row) {
        // Employed 6 months or less takes the lower figure only when the start date proves it.
        const pct = row.pct_new != null && months != null && months <= 6 ? row.pct_new : row.pct
        rate = Math.round(cls.hourly * pct * 100) / 100
        if (pct < 1) notes.add(`Junior rate: ${Math.round(pct * 100)}% of ${cls.label} at age ${age} (${r.junior.clause}).`)
      }
    }
    floor[k] = rate
  }
  if (age == null) notes.add('Date of birth is not recorded, so the adult rate is used. Junior rates are unknown until it is entered.')
  return { floor, notes: [...notes], age }
}

export interface PayExtras { floor?: Partial<Record<VerifiedAwardKind, number>>; minEngagementHours: number | null; missedMeal: { pct: number; afterHours: number } | null; notes: string[] }
/**
 * Everything beyond the hourly rate that the award adds to one worked shift, for the pay engine (award-pay.ts): this person's
 * own minimum, the shortest shift they must be paid for, and the extra for a meal break that was needed and not recorded.
 * With several candidate awards each takes whichever pays the employee more.
 */
export function payExtras(person: PayPerson | null, employmentType: string | null, awards: VerifiedAwardKind[], date: string, shift: { workedHours: number; breakMinutes: number }): PayExtras {
  const kinds = awards.length ? awards : (Object.keys(AWARD_RULES) as VerifiedAwardKind[]), eff = effectiveRules(kinds)
  const f = person ? personFloor(person, kinds, date) : null
  const minEngagementHours = employmentType === 'casual' ? eff.min_engagement.casual : employmentType === 'part_time' ? eff.min_engagement.part_time : null
  let missedMeal: PayExtras['missedMeal'] = null
  if (mealMinutesNeeded(kinds, shift.workedHours) > (Number(shift.breakMinutes) || 0)) {
    const rules = kinds.map(k => AWARD_RULES[k].missed_meal).filter((m): m is NonNullable<AwardRules['missed_meal']> => !!m)
    if (rules.length) missedMeal = { pct: Math.max(...rules.map(m => m.pct)), afterHours: Math.min(...rules.map(m => m.after_hours)) }
  }
  return { floor: f?.floor, minEngagementHours, missedMeal, notes: f?.notes ?? [] }
}
