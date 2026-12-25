/**
 * TEAM-7 — the alerts that need nothing but what the roster page already has, worked out there and then, so a short night or a shift on leave
 * is on the chip as it lands and not when the server answers. It is the same check in the same words (roster-check.ts); the server's answer
 * takes its place a moment later, with everything this page cannot know. Pure and client-safe.
 */
import type { VerifiedAwardKind } from './award-pay'
import type { DayLineData } from './dayline-load'
import { checkRoster, type Breach, type BreachKind, type CheckShift } from './roster-check'

/** One shift, or one person's neighbouring shifts, is enough to decide these. */
export const QUICK: readonly BreachKind[] = ['rest', 'on_leave', 'min_shift', 'day_hours', 'meal_break']
type Line = Pick<DayLineData, 'week' | 'today' | 'people'> & { check: Pick<DayLineData['check'], 'near' | 'leave'> & { awards?: VerifiedAwardKind[] } }

export function quickBreaches(shifts: Array<CheckShift & { absent?: unknown }>, line: Line): Breach[] {
  if (!line.check.awards) return []   // an older answer without them: wait for the server rather than guess the rule
  return checkRoster({
    weekStart: line.week, today: line.today, awards: line.check.awards, published: false, shifts: shifts.filter(s => !s.absent), near: line.check.near.map(s => ({ ...s, break_minutes: Number(s.break_minutes) || 0 })),
    people: line.people.map(p => ({ id: p.id, name: p.name, employment_type: p.type, date_of_birth: null })), leave: line.check.leave.filter(l => l.status === 'approved'),
  }).filter(b => QUICK.includes(b.kind))
}
/** What to show until the server answers: what this page can tell now, and the server's last word on everything else, for shifts still there. */
export function meanwhile<T extends { kind: string; shift_id: string | null }>(quick: T[], last: T[], shifts: Array<{ id: string }>): T[] {
  const here = new Set(shifts.map(s => s.id))
  return [...quick, ...last.filter(b => !(QUICK as readonly string[]).includes(b.kind) && (!b.shift_id || here.has(b.shift_id)))]
}
