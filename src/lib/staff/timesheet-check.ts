/**
 * TEAM-1 — which timesheets are fine and which need a look. Exceptions first: an owner should read three lines, not thirty.
 *
 * Every reason is a fact with its minutes, from the clock and the PUBLISHED roster. If the week had no published roster,
 * nothing is said about being late or unrostered, because nobody was told when to come.
 * Pay is the verified-award engine's; no rate on file is unknown, never $0.
 * Pure and client-safe.
 */
import { minimumLeft, type Visit } from './engagements'
import { priceShiftPay, type PayFlag, type PayLineType, type VerifiedAwardKind } from './award-pay'
import type { AuState } from '@/lib/au-public-holidays'
import { localWallClock } from './award-pay'
import { mealMinutesNeeded, payExtras, type PayPerson } from './award-rules'
import type { WeekSoFar } from './week-hours'

export const GRACE_MIN = 5
export const DRIFT_MIN = 15
export const BREAK_NEEDED_AFTER_H = 5
export const OPEN_TOO_LONG_H = 16

export type IssueKind = 'no_clock_out' | 'late' | 'left_early' | 'longer' | 'missed_break' | 'short_break' | /** TEAM-7 — a break longer than the rostered one. */ 'long_break' | 'short_shift' | 'not_rostered' | 'no_rate' | 'finish_entered_later' | 'not_linked' | 'overlap'
  // TEAM-2 — how it was clocked: with no signal, far from the venue, with no location or photo, or a question worth asking.
  | 'offline' | 'far_away' | 'no_location' | 'no_photo' | 'buddy' | 'query'
  // TEAM-2 — went ahead against one of the owner's clock rules, and an answer at the clock worth a look.
  | 'rule' | 'answer'
  // TEAM-8 — the person says it is wrong, from their own phone (hours-claims.ts).
  | 'wrong'
export interface Issue { kind: IssueKind; text: string }
export interface SheetIn { break_type?: string | null; id: string; staff_member_id: string | null; staff_name: string; clock_in: string; clock_out: string | null; break_minutes: number | null; hours_worked?: number | null; pay_rate_cents: number | null; approved: boolean | null; finish_entered_later?: boolean; from_phone?: boolean; /** TEAM-2 — lines about how it was clocked (clock-checks.ts). */ extra?: Issue[] }
export interface Planned { start_time: string; end_time: string; break_minutes: number; role: string | null }
export interface Checked {
  id: string; staff_member_id: string | null; name: string; date: string; from: string; to: string | null
  hours: number | null; pay_cents: number | null; pay_flags: PayFlag[]; planned: string | null; from_phone: boolean
  approved: boolean; issues: Issue[]; clean: boolean; running: boolean
  /** TEAM-3 — minutes after the rostered start (negative = early) and after the rostered finish; null when not rostered. */
  late_min?: number | null; over_min?: number | null
  /** Hours added to reach the award's shortest shift, and what was changed after the clock, newest last. */
  topup_hours?: number; history?: string[]
  /** TEAM-7 — the break taken and the break rostered, minutes (rostered is null when there was no shift to compare with). */
  break_min?: number; planned_break_min?: number | null
  /** TEAM-7 — the area the person works in; null = not recorded. */
  area?: string | null
  /** TEAM-7 (bar 24) — the pay for this timesheet split by type. Money sits under `pay_cents` and `pay_rate_cents` so hidePay blanks it for a manager who may not see pay. */
  pay_lines?: SheetPayLine[]
}
/** One type of pay on one timesheet. The same lines as award-pay.ts PayLine, with the money under the names hidePay knows. */
export interface SheetPayLine { type: PayLineType; hours: number; pay_rate_cents: number | null; pay_cents: number | null; multiplier: number | null; reason: string; overtime_tier?: 'verified' | 'unverified' }
export interface PayContext { awards: VerifiedAwardKind[]; state: AuState; timezone: string }

const min = (wall: string) => Date.parse(wall.slice(0, 16) + ':00Z') / 60_000
export const span = (m: number) => { const h = Math.floor(m / 60), r = Math.round(m % 60); return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r} min` }

/**
 * TEAM-3 — `person` (classification level, date of birth…) lets the engine use their own award minimum, and the award's
 * extras are always applied: paid up to the shortest shift, and the loading for a meal break that was needed and not recorded.
 */
export function payFor(s: Pick<SheetIn, 'clock_in' | 'clock_out' | 'hours_worked' | 'pay_rate_cents' | 'break_minutes' | 'break_type'>, employmentType: string | null, c: PayContext, rateOnFile: number | null = null, person: PayPerson | null = null, visit?: Visit, week?: WeekSoFar | null): { cents: number | null; hours: number | null; flags: PayFlag[]; topup_hours?: number; lines?: SheetPayLine[] } {
  if (!s.clock_out) return { cents: null, hours: null, flags: [] }
  const rate = Number(s.pay_rate_cents) || Number(rateOnFile) || null
  const worked = Math.max(0, (Date.parse(s.clock_out) - Date.parse(s.clock_in)) / 3600_000 - (s.break_type === 'paid' ? 0 : Number(s.break_minutes) || 0) / 60)
  const hours = s.hours_worked != null && Number(s.hours_worked) > 0 ? Number(s.hours_worked) : +worked.toFixed(2)
  if (!rate) return { cents: null, hours, flags: ['rate_unknown'] }
  const x = payExtras(person, employmentType, c.awards, localWallClock(s.clock_in, c.timezone).slice(0, 10), { workedHours: hours, breakMinutes: Number(s.break_minutes) || 0 })
  const p = priceShiftPay({ start: s.clock_in, end: s.clock_out, paidHours: hours, rateCents: rate, employmentType, awards: c.awards, state: c.state, timezone: c.timezone, floor: x.floor, minEngagementHours: minimumLeft(x.minEngagementHours, visit), missedMeal: x.missedMeal, juniorWords: x.notes.find(n => n.startsWith('Junior rate:')) ?? null, week })
  const lines: SheetPayLine[] = p.lines.map(l => ({ type: l.type, hours: l.hours, pay_rate_cents: l.rate_cents, pay_cents: l.cents, multiplier: l.multiplier, reason: l.reason, ...(l.overtime_tier ? { overtime_tier: l.overtime_tier } : {}) }))
  return { cents: p.cents, hours, flags: p.flags, ...(p.topup_hours ? { topup_hours: p.topup_hours } : {}), lines }
}

export function checkSheet(s: SheetIn, planned: Planned | null, weekHadRoster: boolean, employmentType: string | null, c: PayContext, now: string, rateOnFile: number | null = null, person: PayPerson | null = null, visit?: Visit, week?: WeekSoFar | null): Checked {
  const inWall = localWallClock(s.clock_in, c.timezone), outWall = s.clock_out ? localWallClock(s.clock_out, c.timezone) : null
  const issues: Issue[] = [], add = (kind: IssueKind, text: string) => issues.push({ kind, text })
  const openFor = (Date.parse(now) - Date.parse(s.clock_in)) / 3600_000
  const running = !s.clock_out && openFor <= OPEN_TOO_LONG_H
  const pay = payFor(s, employmentType, c, rateOnFile, person, visit, week)
  let lateMin: number | null = null, overMin: number | null = null
  if (!s.clock_out && !running) add('no_clock_out', 'Never clocked out. Add the finish time.')
  if (!s.staff_member_id) add('not_linked', 'Not linked to a staff record, so it cannot be paid to anyone.')
  if (planned) {
    const late = min(inWall) - min(planned.start_time)
    lateMin = late
    if (late > GRACE_MIN) add('late', `Started ${span(late)} late (rostered ${planned.start_time.slice(11, 16)}).`)
    if (outWall) {
      const over = min(outWall) - min(planned.end_time)
      overMin = over
      if (over < -DRIFT_MIN) add('left_early', `Finished ${span(-over)} before the rostered ${planned.end_time.slice(11, 16)}.`)
      if (over > DRIFT_MIN) add('longer', `Finished ${span(over)} after the rostered ${planned.end_time.slice(11, 16)}.`)
      if (over <= DRIFT_MIN && late < -DRIFT_MIN) add('longer', `Started ${span(-late)} before the rostered ${planned.start_time.slice(11, 16)}.`)
    }
  } else if (weekHadRoster && s.staff_member_id) add('not_rostered', 'Was not on the published roster at this time.')
  if (s.clock_out) {
    const onSite = min(outWall!) - min(inWall)
    // TEAM-3 — the award's own break table (award-rules.ts), not one rule for everyone; the flat 5-hour rule still stands where it asks for more.
    const took = Number(s.break_minutes) || 0, need = Math.max(onSite > BREAK_NEEDED_AFTER_H * 60 ? 1 : 0, mealMinutesNeeded(c.awards, (onSite - took) / 60))
    const extra = pay.flags.includes('missed_meal_extra') ? ' The award adds 50% for each hour worked past the sixth when no meal break is given; that is in the pay shown.' : ''
    if (need > 0 && took === 0) add('missed_break', `Worked ${span(onSite)} with no break recorded.${need > 1 ? ` The award asks for an unpaid meal break of at least ${need} minutes on a shift that long.` : ''}${extra}`)
    else if (need > took) add('short_break', `Took a ${took}-minute break on a ${span(onSite)} shift. The award asks for at least ${need} minutes.${extra}`)
    // TEAM-7 — a break longer than the one rostered, by more than the same few minutes of grace a late start gets.
    const rosteredBreak = planned ? Number(planned.break_minutes) || 0 : 0
    if (rosteredBreak > 0 && took > rosteredBreak + GRACE_MIN) add('long_break', `Took a ${took} min break on a ${rosteredBreak} min one: ${took - rosteredBreak} min over.`)
    if (visit?.tap && visit.last) add('short_shift', 'On the clock for under 10 minutes, so only that time is paid. If this was someone trying the clock, there is nothing to do. If they came in for a shift and were sent home, the award’s shortest shift is owed: change the finish time.')
    if (pay.topup_hours) add('short_shift', `Shorter than the award’s minimum shift, so ${pay.topup_hours} more ${pay.topup_hours === 1 ? 'hour is' : 'hours are'} paid.`)
    if (pay.cents === null) add('no_rate', 'No pay rate on file, so the pay is unknown.')
  }
  if (s.finish_entered_later) add('finish_entered_later', 'Forgot to clock out and typed the finish time later.')
  for (const x of s.extra ?? []) add(x.kind, x.text)
  return {
    id: s.id, staff_member_id: s.staff_member_id, name: s.staff_name, date: inWall.slice(0, 10), from: inWall.slice(11, 16), to: outWall?.slice(11, 16) ?? null,
    hours: pay.hours, pay_cents: pay.cents, pay_flags: pay.flags, planned: planned ? `${planned.start_time.slice(11, 16)}–${planned.end_time.slice(11, 16)}` : null, from_phone: !!s.from_phone,
    approved: s.approved === true, issues, clean: !!s.clock_out && issues.length === 0, running,
    late_min: lateMin, over_min: overMin, ...(pay.topup_hours ? { topup_hours: pay.topup_hours } : {}),
    break_min: Number(s.break_minutes) || 0, planned_break_min: planned ? Number(planned.break_minutes) || 0 : null,
    ...(pay.lines?.length ? { pay_lines: pay.lines } : {}),
  }
}

/**
 * TEAM-3 — may this timesheet approve itself under the owner's tolerance? Only when it matches a published shift, start and
 * finish are each within `toleranceMin` of it, and nothing else is wrong. The hours approved are the hours clocked: a
 * timesheet is never trimmed to the roster. Anything else, overtime included, waits for a person.
 */
export function autoApprovable(k: Checked, toleranceMin: number): boolean {
  if (k.approved || k.running || k.to == null || k.planned == null || k.late_min == null || k.over_min == null || k.pay_cents == null) return false
  if (Math.abs(k.late_min) > toleranceMin || Math.abs(k.over_min) > toleranceMin) return false
  return k.issues.every(i => i.kind === 'late' || i.kind === 'left_early' || i.kind === 'longer')
}

/** The same person on the clock twice at once: both are held back, since paying both pays the hour twice. */
export function markOverlaps(sheets: SheetIn[], checked: Checked[]): Checked[] {
  const byId = new Map(sheets.map(s => [s.id, s]))
  return checked.map(k => {
    const a = byId.get(k.id)!
    const other = a.staff_member_id && a.clock_out && sheets.find(b => b.id !== a.id && b.staff_member_id === a.staff_member_id && b.clock_out && b.clock_in < a.clock_out! && b.clock_out > a.clock_in)
    return other ? { ...k, clean: false, issues: [...k.issues, { kind: 'overlap' as const, text: 'Overlaps another timesheet for the same person.' }] } : k
  })
}

/** TEAM-2 — a question about the clock (two people on one phone, a run of exact times) is shown on each timesheet it is about. */
export function markSignals(checked: Checked[], signals: Array<{ sheet_ids: string[]; question: string }>): Checked[] {
  return checked.map(k => {
    const mine = signals.filter(g => g.sheet_ids.includes(k.id))
    return mine.length ? { ...k, clean: false, issues: [...k.issues, { kind: 'buddy' as const, text: mine.map(g => g.question).join(' ') }] } : k
  })
}
