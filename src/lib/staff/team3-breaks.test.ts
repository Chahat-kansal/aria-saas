import { describe, expect, it } from 'vitest'
/** TEAM-3 parity row 29 — planned break times. MUTATION CHECK: see RUN-TEAM-3.md. */
import { breakProblems, breakWindow, mealLimitHours, planBreaks, type BreakShift } from './break-plan'
import { checkRoster } from './roster-check'
import { carryAnswers } from './shift-answers'
import { usableShifts } from './roster-shape'

const s = (id: string, a: string, b: string, x: Partial<BreakShift> = {}): BreakShift => ({ id, staff_member_id: 'p' + id, start_time: `2026-12-15T${a}:00`, end_time: `2026-12-15T${b}:00`, break_minutes: 30, ...x })
const names = (id: string) => ({ pa: 'Sam', pb: 'Mia', pc: 'Leo' })[id] ?? id
const rule = (h: number, n: number) => ({ day_of_week: 2, hour_of_day: h, min_staff: n, required_role: null })

describe('planning', () => {
  it('puts one break near the middle, and never two at once when there is room', () => {
    expect(planBreaks([s('a', '08:00', '14:00')], [], 5)[0].break_at).toBe('10:45')
    const p = planBreaks([s('a', '08:00', '14:00'), s('b', '08:00', '14:00'), s('c', '08:00', '14:00')], [], 5), w = p.map(x => breakWindow(x)!)
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(w[i].from >= w[j].to || w[j].from >= w[i].to).toBe(true)
  })
  it('starts before the award’s limit, keeps a time already chosen, and leaves shifts with no break alone', () => {
    const p = planBreaks([s('a', '07:00', '19:00'), s('b', '08:00', '14:00', { break_at: '09:15' }), s('c', '08:00', '11:00', { break_minutes: 0 })], [], 5)
    expect(p[0].break_at! <= '12:00').toBe(true); expect(p[1].break_at).toBe('09:15'); expect(p[2].break_at).toBeUndefined()
  })
  it('works around the owner’s busy hours', () => {
    const p = planBreaks([s('a', '08:00', '16:00'), s('b', '08:00', '16:00')], [rule(11, 2), rule(12, 2)], 5)
    for (const x of p) { const w = breakWindow(x)!, h = [w.from, w.to - 60_000].map(t => new Date(t).getUTCHours()); expect(h.some(v => v === 11 || v === 12)).toBe(false) }
  })
  it('takes the shortest limit among the awards that may apply, and none when none was read', () => { expect(mealLimitHours([6, 5, null])).toBe(5); expect(mealLimitHours([null])).toBeNull() })
  it('a break after midnight belongs to the same shift', () => { const w = breakWindow({ start_time: '2026-12-15T20:00:00', end_time: '2026-12-16T04:00:00', break_minutes: 30, break_at: '00:30' })!; expect(new Date(w.from).toISOString()).toBe('2026-12-16T00:30:00.000Z') })
})

describe('checking', () => {
  const say = (x: BreakShift[], rules = [] as ReturnType<typeof rule>[]) => breakProblems(x, rules, 5, names).map(p => p.text)
  it('is quiet about a good plan and about a break with no time', () => { expect(say([s('a', '08:00', '14:00', { break_at: '11:00' }), s('b', '08:00', '14:00')])).toEqual([]) })
  it('says when a break is outside the shift, too late, or leaves nobody', () => {
    expect(say([s('a', '08:00', '14:00', { break_at: '13:45' })])).toEqual(['Sam’s break at 1:45 pm on Tue 15 Dec is not inside the shift.'])
    expect(say([s('a', '07:00', '15:00', { break_at: '12:30' })])).toEqual(['Sam’s break at 12:30 pm on Tue 15 Dec comes more than 5 hours after they start. A meal break is due before then.'])
    expect(say([s('a', '08:00', '14:00', { break_at: '11:00' }), s('b', '08:00', '14:00', { break_at: '11:15' })])[0]).toBe('Sam’s break at 11 am on Tue 15 Dec leaves nobody on the floor.')
  })
  it('counts the owner’s own minimum, but does not repeat a gap that is there anyway', () => {
    const two = [s('a', '08:00', '14:00', { break_at: '11:00' }), s('b', '08:00', '14:00')]
    expect(say(two, [rule(11, 2)])).toEqual(['Sam’s break at 11 am on Tue 15 Dec leaves 1 on, and you asked for 2.']); expect(say(two, [rule(11, 3)])).toEqual([])
    expect(say([s('a', '08:00', '14:00', { break_at: '11:00' })])).toEqual([])   // someone working alone
  })
  it('reaches the roster check, and the time survives a save', () => {
    const sh = { ...s('a', '07:00', '15:00', { break_at: '12:30' }), staff_member_id: 'pa' }
    const b = checkRoster({ weekStart: '2026-12-14', today: '2026-12-14', awards: ['retail'], published: false, people: [{ id: 'pa', name: 'Sam', employment_type: 'casual', date_of_birth: null }], shifts: [sh] })
    expect(b.filter(x => x.kind === 'break_time')).toHaveLength(1)
    const kept = usableShifts([sh]).shifts; expect(kept[0].break_at).toBe('12:30'); expect(carryAnswers(kept, kept, { wasPublished: true, at: 'x' })[0].break_at).toBe('12:30')
  })
})
