/** M15 — super for each pay. The dates marked ATO are the ATO's own worked examples (read 27 Dec 2026). */
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
const made: Array<Record<string, unknown>> = []
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async (p: Record<string, unknown>) => { made.push(p); return 'd' + made.length } }))
import { addAtoBusinessDays, isAtoBusinessDay } from '@/lib/au-public-holidays'
import { notesToShow, paidOn, withPaid } from './pay-paid-notes'
import { owing, superPays, superSentOn, withSuperSent, type SuperRun } from './super-due'
import { loadSuper, markSuperSent } from './super-due-load'
import { reset, rowsOf, state } from './team3-fake-db'

const line = (id: string, cents: number) => ({ staff_member_id: id, staff_name: id, super_cents: cents, timesheet_ids: [] })
const run = (id: string, start: string, end: string, paid: string, lines: unknown[], x: Partial<SuperRun> = {}): SuperRun => ({ id, period_start: start, period_end: end, status: 'approved', approved_on: paid, notes: withPaid('', paid), line_items: lines, ...x })

describe('business days as the ATO counts them', () => {
  it('matches the ATO examples: Mary 9 July to 7 August, Francine 4 to 15 September', () => {
    expect(addAtoBusinessDays('2026-07-09', 20)).toBe('2026-08-07')   // needs the NT's Picnic Day to be skipped
    expect(addAtoBusinessDays('2026-09-04', 7)).toBe('2026-09-15')
  })
  it('skips a holiday in any state, but not one for part of a state or part of a day', () => {
    expect(isAtoBusinessDay('2026-11-03')).toBe(false)   // Melbourne Cup, Victoria only
    expect(isAtoBusinessDay('2026-10-22')).toBe(true)    // Royal Hobart Show, part of Tasmania
    expect(isAtoBusinessDay('2026-12-31')).toBe(true)    // an evening in the NT and SA
  })
})

describe('super for each pay', () => {
  it('counts from the day it was paid, not the day it was approved, and says which', () => {
    const [p] = superPays([run('r', '2026-08-31', '2026-09-06', '2026-09-04', [line('a', 1000), line('b', 500)], { approved_on: '2026-09-08' })], {}, '2026-09-10')
    expect(p).toMatchObject({ pay_day: '2026-09-04', due: '2026-09-15', cents: 1500, people: 2, paid_marked: true, state: 'soon', business_days_left: 3 })
    expect(superPays([run('r', '2026-08-31', '2026-09-06', '2026-09-08', [line('a', 1000)], { notes: null })], {}, '2026-09-08')[0]).toMatchObject({ pay_day: '2026-09-08', paid_marked: false })
  })
  it('a new person has 20 business days, their next pay shares that date, and everybody else keeps theirs', () => {
    const runs = [run('1', '2026-07-01', '2026-07-08', '2026-07-09', [line('mary', 900), line('old', 100)]), run('2', '2026-07-09', '2026-07-15', '2026-07-16', [line('mary', 900), line('old', 100)]), run('3', '2026-07-30', '2026-08-05', '2026-08-06', [line('mary', 900), line('old', 100)])]
    const [c, b, a] = superPays(runs, { mary: '2026-07-02', old: '2020-01-01' }, '2026-07-17')
    expect(a).toMatchObject({ due: '2026-07-20', later: [{ name: 'mary', cents: 900, due: '2026-08-07' }] })
    expect(b.later).toEqual([{ name: 'mary', cents: 900, due: '2026-08-07' }])
    expect(c).toMatchObject({ due: '2026-08-17', later: [] })
  })
  it('late, sent and sent late are told apart; quarters before July 2026, drafts and cancelled runs are left out', () => {
    const r = (id: string, sent: string | null, x: Partial<SuperRun> = {}) => run(id, '2026-08-31', '2026-09-03', '2026-09-04', [line('a', 100)], { notes: withSuperSent(withPaid('left out: 2', '2026-09-04'), sent), ...x })
    const all = superPays([r('late', null), r('sent', '2026-09-15'), r('sentlate', '2026-09-16'), r('draft', null, { status: 'draft' }), run('old', '2026-06-01', '2026-06-07', '2026-06-08', [line('a', 100)])], {}, '2026-09-16')
    expect(Object.fromEntries(all.map(p => [p.run_id, p.state]))).toEqual({ late: 'late', sent: 'sent', sentlate: 'sent_late' })
    expect(owing(all)).toMatchObject({ cents: 100, late: 1, next: { run_id: 'late' } })
  })
  it('the two dates and the other notes never overwrite each other', () => {
    const n = withPaid(withSuperSent('4 timesheets were left out', '2026-09-10'), '2026-09-04')
    expect([paidOn(n), superSentOn(n), notesToShow(n)]).toEqual(['2026-09-04', '2026-09-10', '4 timesheets were left out'])
    expect(superSentOn(withSuperSent(n, null))).toBeNull(); expect(paidOn(withSuperSent(n, null))).toBe('2026-09-04')
  })
})

describe('on the database', () => {
  const at = new Date('2026-09-10T02:00:00Z'), ID = 'r1'
  beforeEach(() => {
    made.length = 0
    reset({ businesses: [{ id: 'b1', name: 'Test Cafe' }], staff_members: [{ id: 'a', business_id: 'b1', first_name: 'Ann', status: 'active', pay_rate_cents: 3000, start_date: '2020-01-01' }, { id: 'b', business_id: 'b1', first_name: 'Ben', status: 'active', pay_rate_cents: null }] })
    rowsOf('payroll_runs').push({ id: ID, business_id: 'b1', period_start: '2026-08-31', period_end: '2026-09-06', status: 'approved', approved_at: '2026-09-07T02:00:00Z', updated_at: '2026-09-07T02:00:00Z', notes: 'Marked as paid on 2026-09-04', line_items: [{ ...line('a', 12000), timesheet_ids: ['t1'] }] })
    const sheet = (id: string, who: string, day: string) => ({ id, business_id: 'b1', staff_member_id: who, clock_in: day + 'T00:00:00Z', clock_out: day + 'T10:00:00Z', hours_worked: 10 })
    rowsOf('pos_timesheets').push(sheet('t1', 'a', '2026-09-01'), sheet('t2', 'a', '2026-09-08'), sheet('t3', 'b', '2026-09-08'))
    rowsOf('pos_rosters').push({ id: 'w', business_id: 'b1', week_start: '2026-09-14', published: true, total_cost_cents: 100000, shifts: [{}] })
  })
  it('what is coming counts each hour once and names the hours it cannot price', async () => {
    const v = await loadSuper('b1', at)
    expect(v).toMatchObject({ owed_cents: 12000, late: 0, coming: { building_cents: 3600, building_hours: 20, unpriced_hours: 10, rostered: [{ week_start: '2026-09-14', cents: 12000 }] } })
  })
  it('marking it as sent keeps the paid day, refuses the future and another business', async () => {
    expect(await markSuperSent('b1', ID, '2026-09-11', at)).toMatchObject({ status: 400 })
    expect(await markSuperSent('b2', ID, '2026-09-10', at)).toMatchObject({ status: 404 })
    expect(await markSuperSent('b1', ID, '2026-09-10', at)).toBeNull()
    expect(rowsOf('payroll_runs')[0].notes).toBe('Marked as paid on 2026-09-04\nSuper sent on 2026-09-10')
    expect((await loadSuper('b1', at)).owed_cents).toBe(0)
  })
  it('a failed read stops, instead of saying nothing is owed', async () => { state.fail = t => (t === 'payroll_runs' ? 'boom' : null); await expect(loadSuper('b1', at)).rejects.toThrow('payroll_runs read failed') })
  it('reminds once for each pay', async () => {
    const { remindSuper } = await import('./super-remind')
    expect(await remindSuper('b1', at)).toBe(1)
    expect(made[0]).toMatchObject({ title: 'Send super for 31 August to 6 September: due by 15 September', amount_cents: 12000 })
    rowsOf('aria_autopilot_actions').push({ id: 'x', business_id: 'b1', action_type: 'super_reminder', title: made[0].title })
    expect(await remindSuper('b1', at)).toBe(0)
    expect(await remindSuper('b1', new Date('2026-09-07T02:00:00Z'))).toBe(0)
  })
})
