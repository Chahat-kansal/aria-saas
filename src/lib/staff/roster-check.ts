/**
 * TEAM-3 — what is wrong with a week before it is published, one sentence each. Pure. Runs on the roster the owner is looking
 * at (auto-built or edited by hand), so a hand-made 1-hour shift or a late finish before an early start is caught too.
 *
 * Every limit comes from award-rules.ts (read from the awards on 23 Dec 2026) or the national 38-hour week. A rule Aria could
 * not read is listed as "not checked", never guessed. Nothing here blocks publishing: the owner decides (roster-check-load.ts holds the stops an owner can switch on).
 */
import type { VerifiedAwardKind } from './award-pay'
import { breakProblems, mealLimitHours } from './break-plan'
import { offDuring, type Window } from './time-off'
import { coverShortfalls, type HourRule } from './cover-rules-words'
import { AWARD_RULES, ratesStale, ageOn, effectiveRules, mealMinutesNeeded } from './award-rules'

export interface CheckPerson { id: string; name: string; employment_type: string | null; date_of_birth: string | null; lapsed?: Array<{ name: string; expiry: string; /** TEAM-7 — false = not a certificate for the work (work-papers.ts): said, but not a breach. */ blocks?: boolean }>; /** Must-do courses they were given and have not finished. */ unfinished?: string[] }
export interface CheckShift { id: string; staff_member_id: string; start_time: string; end_time: string; break_minutes: number; role?: string | null; told?: string | null; break_at?: string | null }
export interface RosterCheckInput {
  weekStart: string
  today: string
  /** The week being checked, naive venue times. */
  shifts: CheckShift[]
  /** Shifts either side of the week (rest between shifts crosses a Sunday night). */
  near?: CheckShift[]
  /** The same people's shifts at other sites, a week either side. They count for rest, for the week's hours and for being in two places at once. */
  elsewhere?: Array<CheckShift & { site: string; published: boolean }>
  people: CheckPerson[]
  awards: VerifiedAwardKind[]
  /** True when staff can already see this week: changes inside the notice period are then called out. */
  published: boolean
  leave?: Array<{ staff_id: string; start_date: string; end_date: string; part?: Window | null }>
  /** The owner's own cover rules for this site, who can do what, and days the shop may be shut. */
  cover?: { rules: HourRule[]; can: (staffId: string, role: string) => boolean; skip?: string[] }
}
export type BreachKind = 'rest' | 'min_shift' | 'day_hours' | 'week_hours' | 'meal_break' | 'on_leave' | 'certificate' | 'training' | 'under_18' | 'short_notice' | 'two_places' | 'cover' | 'break_time' | 'not_checked'
export interface Breach { kind: BreachKind; level: 'breach' | 'check'; staff_member_id: string | null; shift_id: string | null; date: string; text: string }

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const ms = (naive: string) => Date.parse(naive.slice(0, 16) + ':00Z')
const dayOf = (naive: string) => { const d = new Date(naive.slice(0, 10) + 'T12:00:00Z'); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` }
const clock = (naive: string) => { const h = Number(naive.slice(11, 13)), m = naive.slice(14, 16); return `${h % 12 || 12}${m === '00' ? '' : ':' + m} ${h < 12 ? 'am' : 'pm'}` }
const hrs = (x: number) => `${+x.toFixed(2)} ${+x.toFixed(2) === 1 ? 'hour' : 'hours'}`
export const paidHoursOf = (s: Pick<CheckShift, 'start_time' | 'end_time' | 'break_minutes'>) => Math.max(0, (ms(s.end_time) - ms(s.start_time)) / 3_600_000 - (Number(s.break_minutes) || 0) / 60)
/** What staff were last told for a shift (shift-answers.ts writes the same string). */
/** The times a person was told, to the minute. One rule for publishing, for who still has to hear, and for the notice check: they used to have one each. */
export const toldKey = (s: Pick<CheckShift, 'start_time' | 'end_time'>) => `${s.start_time.slice(0, 16)}|${s.end_time.slice(0, 16)}`
/** Were they told of the shift at these times? What is already stored carries seconds, and is read to the minute like everything else. */
export const wasTold = (s: Pick<CheckShift, 'start_time' | 'end_time' | 'told'>): boolean => { const [start, end] = (s.told ?? '').split('|'); return !!end && toldKey({ start_time: start, end_time: end }) === toldKey(s) }

export function checkRoster(input: RosterCheckInput): Breach[] {
  const eff = effectiveRules(input.awards), out: Breach[] = []
  const who = new Map(input.people.map(p => [p.id, p]))
  const add = (b: Breach) => out.push(b)
  const under = eff.confirmed ? `the ${eff.names}` : `the strictest award that may cover you (${eff.names})`
  const weekEnd = new Date(Date.parse(input.weekStart + 'T12:00:00Z') + 6 * 86_400_000).toISOString().slice(0, 10)
  const inWeek = input.shifts.filter(s => s.start_time.slice(0, 10) >= input.weekStart && s.start_time.slice(0, 10) <= weekEnd)
  const byPerson = new Map<string, CheckShift[]>()
  for (const s of [...inWeek, ...(input.near ?? []), ...(input.elsewhere ?? []).filter(e => e.published)]) { const l = byPerson.get(s.staff_member_id) ?? []; l.push(s); byPerson.set(s.staff_member_id, l) }

  for (const [id, list] of byPerson) {
    const p = who.get(id), name = p?.name ?? 'Someone', casual = p?.employment_type === 'casual'
    const sorted = [...list].sort((a, b) => a.start_time.localeCompare(b.start_time)), mine = sorted.filter(s => inWeek.includes(s))
    if (!mine.length) continue

    // Rest between one day's finish and the next start.
    if (eff.rest_hours != null) for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1], b = sorted[i]
      if (!inWeek.includes(a) && !inWeek.includes(b)) continue
      const gap = (ms(b.start_time) - ms(a.end_time)) / 3_600_000
      if (gap >= 0 && gap < eff.rest_hours && a.start_time.slice(0, 10) !== b.start_time.slice(0, 10)) add({
        kind: 'rest', level: casual ? 'check' : 'breach', staff_member_id: id, shift_id: b.id, date: b.start_time.slice(0, 10),
        text: `${name} finishes at ${clock(a.end_time)} on ${dayOf(a.end_time)} and starts at ${clock(b.start_time)} on ${dayOf(b.start_time)}: ${hrs(gap)} off. ${under[0].toUpperCase() + under.slice(1)} asks for ${eff.rest_hours}.${casual ? ' The rule may not cover casuals, but it is still a short night.' : ''}`,
      })
    }

    let week = 0, counted = 0
    for (const s of mine) {
      const date = s.start_time.slice(0, 10), paid = paidHoursOf(s), onSite = (ms(s.end_time) - ms(s.start_time)) / 3_600_000
      const min = casual ? eff.min_engagement.casual : p?.employment_type === 'part_time' ? eff.min_engagement.part_time : null
      if (min != null && paid > 0 && paid < min - 1e-9) add({ kind: 'min_shift', level: 'breach', staff_member_id: id, shift_id: s.id, date, text: `${name}’s ${dayOf(s.start_time)} shift is ${hrs(paid)}. The shortest shift for a ${casual ? 'casual' : 'part-timer'} under ${under} is ${min} hours, so ${min} are paid.` })
      const max = casual ? eff.max_ordinary_day.casual : eff.max_ordinary_day.ft_pt
      if (max != null && paid > max + 1e-9) add({ kind: 'day_hours', level: 'breach', staff_member_id: id, shift_id: s.id, date, text: `${name}’s ${dayOf(s.start_time)} shift is ${hrs(paid)}. Ordinary hours stop at ${max} a day under ${under}; the rest is overtime.` })
      const need = mealMinutesNeeded(input.awards, onSite - (Number(s.break_minutes) || 0) / 60)
      if (need > (Number(s.break_minutes) || 0)) add({ kind: 'meal_break', level: 'breach', staff_member_id: id, shift_id: s.id, date, text: `${name}’s ${dayOf(s.start_time)} shift is ${hrs(onSite)} with ${Number(s.break_minutes) ? `a ${s.break_minutes}-minute break` : 'no break'}. A shift that long needs an unpaid meal break of at least ${need} minutes under ${under}.` })
      const away = (input.elsewhere ?? []).filter(e => e.staff_member_id === id)
      for (const e of away) if (ms(e.start_time) < ms(s.end_time) && ms(e.end_time) > ms(s.start_time)) add({ kind: 'two_places', level: e.published ? 'breach' : 'check', staff_member_id: id, shift_id: s.id, date, text: `${name} is also down for ${e.site} on ${dayOf(e.start_time)}, ${clock(e.start_time)} to ${clock(e.end_time)}${e.published ? '' : ' (a draft there)'}. They cannot be in two places.` })
      // Hours at another site count once the roster there is published; a draft may still change.
      const other = away.filter(e => e.published && e.start_time.slice(0, 10) >= input.weekStart && e.start_time < s.start_time).reduce((t, e) => t + paidHoursOf(e), 0)
      const before = week + (other - counted)
      week += (other - counted) + paid; counted = other
      if (before <= 38 && week > 38 + 1e-9) add({ kind: 'week_hours', level: 'breach', staff_member_id: id, shift_id: s.id, date, text: `${name} passes 38 hours on ${dayOf(s.start_time)} (${hrs(week)} by the end of that shift). Hours over 38 a week are overtime.` })
      if ((input.leave ?? []).some(l => l.staff_id === id && (l.part ? offDuring(l, s.start_time, s.end_time) : l.start_date <= date && l.end_date >= date))) add({ kind: 'on_leave', level: 'breach', staff_member_id: id, shift_id: s.id, date, text: `${name} is on approved leave on ${dayOf(s.start_time)} and is rostered.` })
      // A published week changed inside the award's notice period.
      const notice = eff.roster_change_notice_days
      const daysAhead = Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(input.today + 'T00:00:00Z')) / 86_400_000)
      if (input.published && notice != null && daysAhead >= 0 && daysAhead < notice && !wasTold(s)) add({
        kind: 'short_notice', level: casual ? 'check' : 'breach', staff_member_id: id, shift_id: s.id, date,
        text: `${name}’s ${dayOf(s.start_time)} shift is ${s.told ? 'changed' : 'new'} with ${daysAhead === 0 ? 'no notice' : `${daysAhead} ${daysAhead === 1 ? 'day' : 'days'}’ notice`}. ${casual ? 'They are casual, so make sure they have agreed.' : `${under[0].toUpperCase() + under.slice(1)} asks for ${notice} days’ notice of a roster change unless they agree.`}`,
      })
    }
    for (const c of p?.lapsed ?? []) {
      const after = mine.filter(s => s.start_time.slice(0, 10) > c.expiry)
      if (after.length) add({ kind: 'certificate', level: c.blocks === false ? 'check' : 'breach', staff_member_id: id, shift_id: after[0].id, date: after[0].start_time.slice(0, 10), text: `${name}’s ${c.name} ran out on ${dayOf(c.expiry + 'T00:00')}. They are on ${after.length} ${after.length === 1 ? 'shift' : 'shifts'} after that.${c.blocks === false ? ' Check it with them.' : ''}` })
    }
    if (p?.unfinished?.length) add({ kind: 'training', level: 'check', staff_member_id: id, shift_id: mine[0].id, date: mine[0].start_time.slice(0, 10), text: `${name} is on from ${dayOf(mine[0].start_time)} and has not finished ${p.unfinished.map(c => `“${c}”`).join(' and ')}, which you marked as must-do.` })
    const age = ageOn(p?.date_of_birth, mine[0].start_time.slice(0, 10))
    if (age != null && age < 18) add({ kind: 'under_18', level: 'check', staff_member_id: id, shift_id: null, date: mine[0].start_time.slice(0, 10), text: `${name} is ${age}. Hours and times for under-18s are set by state law, and Aria does not check them.` })
  }

  if (input.cover && inWeek.length) {
    const days = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(input.weekStart + 'T12:00:00Z') + i * 86_400_000).toISOString().slice(0, 10)).filter(d => d >= input.today && !input.cover!.skip?.includes(d))
    for (const c of coverShortfalls(days, [...inWeek, ...(input.near ?? [])], input.cover.rules, input.cover.can)) add({ kind: 'cover', level: 'check', staff_member_id: null, shift_id: null, ...c })
  }

  const meal = mealLimitHours((input.awards.length ? input.awards : Object.keys(AWARD_RULES) as VerifiedAwardKind[]).map(k => AWARD_RULES[k].breaks.max_without_meal_hours))
  for (const b of breakProblems(inWeek, input.cover?.rules ?? [], meal, id => who.get(id)?.name ?? 'Someone')) add({ kind: 'break_time', level: 'check', ...b })

  out.sort((a, b) => (a.level === b.level ? a.date.localeCompare(b.date) : a.level === 'breach' ? -1 : 1))
  if (!eff.confirmed) add({ kind: 'not_checked', level: 'check', staff_member_id: null, shift_id: null, date: input.weekStart, text: `Your award is not confirmed, so this was checked against the strictest of: ${eff.names}. Set your business type to narrow it.` })
  { const old = ratesStale(input.today, input.awards); if (old) add({ kind: 'not_checked', level: 'check', staff_member_id: null, shift_id: null, date: input.weekStart, text: old }) }
  for (const u of eff.unknown) add({ kind: 'not_checked', level: 'check', staff_member_id: null, shift_id: null, date: input.weekStart, text: u })
  return out
}

/** "Sam reaches 38 hours on Friday": said before it happens, from the roster still to be worked plus hours already approved this week. */
export function overtimeAhead(people: Array<{ id: string; name: string }>, workedHours: Record<string, number>, upcoming: CheckShift[]): Array<{ staff_member_id: string; text: string; date: string }> {
  const out: Array<{ staff_member_id: string; text: string; date: string }> = []
  for (const p of people) {
    let total = workedHours[p.id] ?? 0
    if (total > 38) continue
    for (const s of upcoming.filter(x => x.staff_member_id === p.id).sort((a, b) => a.start_time.localeCompare(b.start_time))) {
      const before = total
      total += paidHoursOf(s)
      if (before <= 38 && total > 38 + 1e-9) { out.push({ staff_member_id: p.id, date: s.start_time.slice(0, 10), text: `${p.name} passes 38 hours on ${dayOf(s.start_time)}: ${hrs(before)} so far and ${hrs(paidHoursOf(s))} rostered. ${hrs(total - 38)} of it would be overtime.` }); break }
    }
  }
  return out
}

/** The wage target line: what the week costs against forecast sales, beside what the owner is aiming for. */
export function targetLine(targetPct: number | null, costCents: number | null, forecastSales: number | null, unknownRateShifts: number): { pct: number | null; text: string; over: boolean | null } {
  if (costCents == null || !forecastSales || forecastSales <= 0) return { pct: null, over: null, text: targetPct != null ? `Your wage target is ${targetPct}% of sales. Aria cannot say where this week sits: ${costCents == null ? 'some shifts have no pay rate' : 'there is no sales forecast for it yet'}.` : 'No wage target is set.' }
  const pct = +((costCents / 100 / forecastSales) * 100).toFixed(1), missing = unknownRateShifts ? ` ${unknownRateShifts} ${unknownRateShifts === 1 ? 'shift has' : 'shifts have'} no pay rate and are left out.` : ''
  if (targetPct == null) return { pct, over: null, text: `Wages would be ${pct}% of forecast sales. Set a target to see how that compares.${missing}` }
  const diff = Math.round((costCents / 100) - forecastSales * targetPct / 100)
  return { pct, over: pct > targetPct, text: pct > targetPct ? `Wages would be ${pct}% of forecast sales, over your ${targetPct}% target by about $${Math.abs(diff)}.${missing}` : `Wages would be ${pct}% of forecast sales, inside your ${targetPct}% target.${missing}` }
}

export { AWARD_RULES }
