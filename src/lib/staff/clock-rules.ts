/**
 * TEAM-2 — the owner's rules at the clock (all OFF until switched on) and the questions asked at the start or end of a shift.
 *
 * A RULE NEVER STOPS WORK BEING RECORDED. Deputy and others can refuse the tap; a refused tap is worked time nobody wrote down, and hours
 * worked have to be on record and paid. So the clock says what the rule is, and the person either waits or goes ahead and says why. The
 * owner sees both on that timesheet. A tap made with no signal is never held up.
 *
 * QUESTIONS are the owner's own, answered yes or no. Questions about health are not accepted: Aria keeps no health information.
 * Pure and client-safe.
 */
export interface ClockQuestion { id: string; text: string; /** The answer that needs nothing from the owner. */ ok: 'yes' | 'no' }
export interface ClockRules { early_minutes: number | null; rest: boolean; full_break: boolean; ask_in: ClockQuestion[]; ask_out: ClockQuestion[] }
export const RULES_OFF: ClockRules = { early_minutes: null, rest: false, full_break: false, ask_in: [], ask_out: [] }
export const EARLY_CHOICES = [0, 5, 10, 15, 30], MOST_QUESTIONS = 4

// Stems, so "injured", "sickness" and "vaccinated" are caught too. A false alarm costs the owner a reword; a miss stores someone's health.
const HEALTH = /\b(sick|ill\b|illness|unwell|symptom|fever|temperature|cough|cold or flu|flu\b|covid|virus|injur|hurt|pain|medic|prescri|doctor|disab|pregnan|vaccin|mental|depress|anxi|allerg|diagnos|health)/i
export function questionProblem(text: string): string | null {
  const t = text.trim()
  if (t.length < 5) return 'Write the question.'
  if (HEALTH.test(t)) return 'Aria does not keep answers about anyone’s health. If someone is unwell or hurt, they tell you in person.'
  return null
}
const list = (raw: unknown): ClockQuestion[] => (Array.isArray(raw) ? raw : []).filter((q): q is ClockQuestion => !!q && typeof q === 'object' && typeof (q as ClockQuestion).id === 'string' && typeof (q as ClockQuestion).text === 'string' && !questionProblem((q as ClockQuestion).text))
  .slice(0, MOST_QUESTIONS).map(q => ({ id: q.id.slice(0, 40), text: q.text.trim().slice(0, 120), ok: q.ok === 'no' ? 'no' : 'yes' }))
export function normaliseRules(raw: unknown): ClockRules {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, e = r.early_minutes
  return { early_minutes: typeof e === 'number' && Number.isFinite(e) && e >= 0 ? Math.min(120, Math.round(e)) : null, rest: r.rest === true, full_break: r.full_break === true, ask_in: list(r.ask_in), ask_out: list(r.ask_out) }
}

export interface TapFacts {
  action: string
  /** Venue wall clock of the tap, 'YYYY-MM-DDTHH:MM…'. */
  wall: string
  /** The published shift this tap belongs to. */
  planned: { start_time: string; break_minutes: number } | null
  /** The last finished timesheet: wall clock start and finish. */
  last: { start: string; end: string } | null
  /** The award's hours off between shifts. null = Aria could not read one, so nothing is said. */
  rest_hours: number | null
  /** Whole minutes of break so far this shift, the one just ending included. */
  break_minutes: number
}
export interface Stop { kind: 'early' | 'rest' | 'break'; /** Said to the person. */ says: string; /** Said to the owner, before the person's own words. */ owner: string }
const mins = (wall: string) => Date.parse(wall.slice(0, 16) + ':00Z') / 60_000
const wallAt = (m: number) => new Date(m * 60_000).toISOString().slice(11, 16)
const span = (m: number) => { const h = Math.floor(m / 60), r = Math.round(m % 60); return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r} min` }

export function stopFor(r: ClockRules, f: TapFacts): Stop | null {
  const now = mins(f.wall)
  if (f.action === 'in') {
    // The next day's start only: a split shift on one day is not a short night.
    if (r.rest && f.last && f.rest_hours && f.last.start.slice(0, 10) !== f.wall.slice(0, 10)) {
      const off = now - mins(f.last.end), need = f.rest_hours * 60
      if (off >= 0 && off < need) return { kind: 'rest', says: `You finished at ${f.last.end.slice(11, 16)}, ${span(off)} ago. Your workplace asks for ${f.rest_hours} hours off between shifts, which is until ${wallAt(mins(f.last.end) + need)}. Check with your manager before you start.`, owner: `Started ${span(off)} after their last finish, less than the ${f.rest_hours} hours off you ask for.` }
    }
    if (r.early_minutes !== null && f.planned) {
      const before = mins(f.planned.start_time) - now
      if (before > r.early_minutes) return { kind: 'early', says: `Your shift starts at ${f.planned.start_time.slice(11, 16)}. ${r.early_minutes ? `You can clock in from ${wallAt(mins(f.planned.start_time) - r.early_minutes)}.` : 'You can clock in from then.'}`, owner: `Clocked in ${span(before)} before the rostered start.` }
    }
  }
  if (f.action === 'break_end' && r.full_break && f.planned && f.planned.break_minutes > 0 && f.break_minutes < f.planned.break_minutes) {
    const left = f.planned.break_minutes - f.break_minutes
    return { kind: 'break', says: `Your break is ${f.planned.break_minutes} minutes and you have had ${f.break_minutes}. It finishes at ${wallAt(now + left)}.`, owner: `Came back after ${f.break_minutes} of ${f.planned.break_minutes} break minutes.` }
  }
  return null
}
/** What the button that goes ahead says, per rule. */
export const GO_AHEAD: Record<Stop['kind'], string> = { early: 'I am starting work now', rest: 'My manager knows, start now', break: 'I am needed back now' }

export type Answers = Record<string, 'yes' | 'no'>
/** What is kept with the tap: only questions this venue is asking now. null when nothing was answered. */
export function answerEntry(r: ClockRules, action: string, at: string, raw: unknown): Record<string, unknown> | null {
  const asked = action === 'in' ? r.ask_in : action === 'out' ? r.ask_out : [], given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const kept = asked.filter(q => given[q.id] === 'yes' || given[q.id] === 'no').map(q => ({ q: q.text, a: given[q.id], off: given[q.id] !== q.ok }))
  return kept.length ? { type: 'answers', action, at, list: kept } : null
}
type Entry = Record<string, unknown>
/** The lines an owner reads on the timesheet. An answer that needs nothing from them is not a line. */
export function ruleLines(allowances: unknown): Array<{ kind: 'rule' | 'answer'; text: string }> {
  const all = (Array.isArray(allowances) ? allowances : []).filter((e): e is Entry => !!e && typeof e === 'object')
  return [
    ...all.filter(e => e.type === 'rule').map(e => ({ kind: 'rule' as const, text: `${String(e.owner)} They said: “${String(e.why)}”` })),
    ...all.filter(e => e.type === 'answers' && Array.isArray(e.list)).flatMap(e => (e.list as Array<{ q: string; a: string; off: boolean }>).filter(x => x.off).map(x => ({ kind: 'answer' as const, text: `Answered ${x.a} to “${x.q}” when they clocked ${e.action === 'in' ? 'in' : 'out'}.` }))),
  ]
}
