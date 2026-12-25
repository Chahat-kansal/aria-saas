import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 item 1 — leave that builds up by itself. The pure rules against Fair Work's own worked examples, then the whole path
 * (owner's figure → live balance → nightly job) against the fake database that refuses what production refuses.
 *
 * MUTATION CHECK (RUN-TEAM-3.md): removing the 38-hour weekly cap in accrueLeave turned "hours over 38 earn no leave" red.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))

import { reset, rowsOf, state } from './team3-fake-db'
import { accrueLeave, leaveLiability, NES_LEAVE } from './leave-accrual'
import { leaveWarnings, spanWords, type CalLeave } from './leave-calendar'
import { loadLeaveBalances, loadLeaveOverview, runLeaveAccrual, setLeaveBalance, balancesFrom } from './leave-balance'
import { loadTeamRules, saveTeamRules, normaliseTeamRules } from './team-rules'
import { patchHr, readHr } from './person-hr'

const FT = { employment_type: 'full_time', week_hours: null, day_hours: null }
const PT = { employment_type: 'part_time', week_hours: null, day_hours: null }

describe('the National Employment Standards rules (fairwork.gov.au, read 23 Dec 2026)', () => {
  it('a full-time year earns 4 weeks of annual leave and 10 days of sick and carer’s leave', () => {
    const a = accrueLeave(FT, '2025-12-22', '2026-12-20', [], [])   // 52 whole weeks, Monday to Sunday
    expect(a.lines).toHaveLength(52)
    expect(a.ordinary_hours).toBe(1976)
    expect(a.annual_hours).toBe(152)       // 4 × 38
    expect(a.personal_hours).toBe(76)      // Fair Work's example: 38 hours a week earns 76 hours
    expect(a.annual_days).toBe(20)
    expect(a.personal_days).toBe(10)
  })
  it('Fair Work’s part-time example: 19 hours a week earns 38 hours of sick and carer’s leave', () => {
    const a = accrueLeave({ ...PT, week_hours: 19, day_hours: 3.8 }, '2025-12-22', '2026-12-20', [], [])
    expect(a.personal_hours).toBe(38)
    expect(a.annual_hours).toBe(76)
  })
  it('casuals, contractors and an unrecorded employment type build up nothing, and say why', () => {
    for (const t of ['casual', 'contractor', null]) {
      const a = accrueLeave({ employment_type: t, week_hours: null, day_hours: null }, '2026-01-05', '2026-12-20', [{ date: '2026-06-01', hours: 8, approved: true }], [])
      expect(a.annual_hours).toBe(0); expect(a.lines).toEqual([]); expect(a.reason).toBeTruthy()
    }
    expect(accrueLeave({ employment_type: null, week_hours: null, day_hours: null }, '2026-01-05', '2026-01-06', [], []).status).toBe('unknown_type')
  })
  it('part-time with no agreed hours counts approved hours only, and says what is waiting', () => {
    const a = accrueLeave(PT, '2026-12-07', '2026-12-13', [{ date: '2026-12-08', hours: 6, approved: true }, { date: '2026-12-09', hours: 7, approved: true }, { date: '2026-12-10', hours: 5, approved: false }], [])
    expect(a.lines[0].ordinary).toBe(13)
    expect(a.annual_hours).toBe(1)          // 13 / 13
    expect(a.waiting_hours).toBe(5)
    expect(a.lines[0].why).toContain('waiting for approval')
    expect(a.annual_days).toBeNull()        // no day length: hours are shown, days are not guessed
    expect(a.notes.join(' ')).toMatch(/Usual day length is not set/)
  })
  // TEAM-7 (bar 28) — approving hours builds up leave once. It is worked out from the hours each time, never added on, so there is nothing to add twice.
  it('approving a week raises the figure once for someone with no agreed hours; a full-timer already had those hours counted', () => {
    const week = (approved: boolean) => ['07', '08', '09', '10', '11'].map(d => ({ date: `2026-12-${d}`, hours: 7.6, approved }))
    const got = (p: typeof PT, approved: boolean) => accrueLeave(p, '2026-12-07', '2026-12-13', week(approved), []).annual_hours
    expect(got(PT, false)).toBeCloseTo(0, 9)
    expect(got(PT, true)).toBeGreaterThan(2.9)       // 38 / 13
    expect(got(PT, true)).toBe(got(PT, true))
    // Full-time: 38 agreed hours count whether or not the timesheets are approved yet, so approval must not add them again.
    expect(got(FT, false)).toBe(got(PT, true))
    expect(got(FT, true)).toBe(got(FT, false))
  })
  it('hours over 38 a week are overtime and earn no leave', () => {
    const a = accrueLeave(PT, '2026-12-07', '2026-12-13', ['07', '08', '09', '10', '11'].map(d => ({ date: `2026-12-${d}`, hours: 9, approved: true })), [])
    expect(a.lines[0].worked).toBe(45)
    expect(a.lines[0].ordinary).toBe(38)
    expect(a.lines[0].capped).toBe(true)
    expect(a.lines[0].why).toContain('overtime')
  })
  it('never against the employee: more approved hours than agreed are counted; fewer still earn the agreed hours', () => {
    const p = { ...PT, week_hours: 20, day_hours: 5 }
    expect(accrueLeave(p, '2026-12-07', '2026-12-13', [{ date: '2026-12-08', hours: 26, approved: true }], []).lines[0].ordinary).toBe(26)
    expect(accrueLeave(p, '2026-12-07', '2026-12-13', [{ date: '2026-12-08', hours: 4, approved: true }], []).lines[0].ordinary).toBe(20)
  })
  it('paid leave keeps building leave; unpaid leave does not', () => {
    const paid = accrueLeave(FT, '2026-12-07', '2026-12-13', [], [{ leave_type: 'annual', start_date: '2026-12-07', end_date: '2026-12-11', days_taken: 5 }])
    expect(paid.lines[0].ordinary).toBe(38)
    const unpaid = accrueLeave(FT, '2026-12-07', '2026-12-13', [], [{ leave_type: 'unpaid', start_date: '2026-12-07', end_date: '2026-12-11', days_taken: 5 }])
    expect(unpaid.lines[0].unpaid_leave).toBe(38)
    expect(unpaid.lines[0].ordinary).toBe(0)
  })
  it('a part week counts its days; totals round up, never down', () => {
    const a = accrueLeave(FT, '2026-12-09', '2026-12-13', [], [])   // Wed to Sun = 5 of 7 days
    expect(a.lines[0].agreed).toBe(27.14)
    expect(a.annual_hours).toBe(2.09)       // 27.142857 / 13 = 2.0879 → up
  })
  it('carries the pages it was read from', () => {
    expect(NES_LEAVE.read_on).toBe('2026-12-23')
    expect(Object.values(NES_LEAVE.sources).every(u => u.startsWith('https://www.fairwork.gov.au/'))).toBe(true)
  })
})

describe('what unused annual leave would cost', () => {
  it('is hours owed at the base rate, and anyone it cannot price is named, not zeroed', () => {
    const l = leaveLiability([
      { staff_member_id: 'a', name: 'Ana', remaining_days: 10, day_hours: 7.6, rate_cents: 3000 },
      { staff_member_id: 'b', name: 'Ben', remaining_days: 4, day_hours: 7.6, rate_cents: null },
      { staff_member_id: 'c', name: 'Cal', remaining_days: 3, day_hours: null, rate_cents: 2800 },
      { staff_member_id: 'd', name: 'Dee', remaining_days: -2, day_hours: 7.6, rate_cents: 3000 },
    ])
    expect(l.total_cents).toBe(228000)
    expect(l.counted).toBe(2)               // Dee is counted at $0: leave taken in advance is not money owed to her
    expect(l.unknown.map(u => u.why)).toEqual(['no pay rate on file', 'usual day length not set'])
    expect(l.notes.join(' ')).toMatch(/not paid out/)
  })
})

describe('what to know before saying yes', () => {
  const req: CalLeave = { id: 'r', staff_id: 'ana', name: 'Ana Lee', position: 'Barista', leave_type: 'annual', start_date: '2026-12-22', end_date: '2026-12-24', status: 'pending', days_taken: 3 }
  it('says each thing in a sentence and refuses nothing', () => {
    const w = leaveWarnings(req, {
      rules: { leave_blackouts: [{ id: 'x', from: '2026-12-20', to: '2026-12-26', reason: 'Christmas week' }] },
      others: [req, { id: 'o', staff_id: 'ben', name: 'Ben Ng', position: 'barista', leave_type: 'annual', start_date: '2026-12-23', end_date: '2026-12-30', status: 'approved' }, { id: 'c', staff_id: 'cal', name: 'Cal', position: 'Cook', leave_type: 'sick', start_date: '2026-12-01', end_date: '2026-12-02', status: 'approved' }],
      shifts: [{ staff_member_id: 'ana', start_time: '2026-12-23T07:00:00' }, { staff_member_id: 'ben', start_time: '2026-12-23T07:00:00' }],
      team_size: 4, remaining_days: 2,
    })
    expect(w).toEqual([
      'Falls in a time you blocked out for leave: Christmas week (20 to 26 Dec).',
      'Ben Ng is already off 23 to 24 Dec. Both are Barista.',
      'That would leave 2 of 4 people on 23 Dec.',
      'Already on the published roster for 1 shift in this time (23 Dec). It will need cover.',
      'Asks for 3 days; 2 days are left.',
    ])
  })
  it('is silent when nothing is in the way', () => {
    expect(leaveWarnings(req, { rules: { leave_blackouts: [] }, others: [], shifts: [], team_size: 4, remaining_days: 12 })).toEqual([])
    expect(spanWords('2026-12-30', '2027-01-02')).toBe('30 Dec to 2 Jan')
  })
})

describe('the whole path, against the fake database', () => {
  const NOW = new Date('2026-12-20T02:00:00Z')   // Sunday 20 Dec, 1 pm in Melbourne
  beforeEach(() => reset({
    staff_members: [
      { id: 'ana', business_id: 'b1', first_name: 'Ana', last_name: 'Lee', employment_type: 'full_time', pay_type: 'hourly', pay_rate_cents: 3000, pay_per_annum_cents: null, custom_fields: {}, status: 'active', updated_at: '2026-12-01T00:00:00Z' },
      { id: 'pat', business_id: 'b1', first_name: 'Pat', last_name: 'Wu', employment_type: 'part_time', pay_type: 'hourly', pay_rate_cents: 2900, pay_per_annum_cents: null, custom_fields: {}, status: 'active', updated_at: '2026-12-01T00:00:00Z' },
    ],
    staff_leave: [{ id: 'l1', business_id: 'b1', staff_id: 'ana', leave_type: 'annual', start_date: '2026-12-10', end_date: '2026-12-11', days_taken: 2, status: 'approved' }],
    pos_timesheets: [
      // Pat: Tue 8 Dec 9 am to 3 pm Melbourne (approved), Wed 9 Dec (still waiting)
      { id: 't1', business_id: 'b1', staff_member_id: 'pat', clock_in: '2026-12-07T22:00:00Z', clock_out: '2026-12-08T04:30:00Z', break_minutes: 30, break_type: 'unpaid', hours_worked: null, approved: true, status: 'approved' },
      { id: 't2', business_id: 'b1', staff_member_id: 'pat', clock_in: '2026-12-08T22:00:00Z', clock_out: '2026-12-09T04:00:00Z', break_minutes: 0, break_type: 'unpaid', hours_worked: null, approved: false, status: 'pending' },
    ],
  }))

  it('the owner’s figure, plus what built up, less approved leave', async () => {
    expect((await setLeaveBalance('b1', 'ana', 'annual', 10, NOW, '2026-12-07')).error).toBeUndefined()
    const [b] = await loadLeaveBalances('b1', 'ana', NOW)
    expect(b.as_at).toBe('2026-12-07')
    expect(b.built_up_hours).toBe(5.85)     // two weeks of 38 ordinary hours / 13
    expect(b.built_up_days).toBe(0.77)
    expect(b.accrued_days).toBe(10.77)
    expect(b.taken_days).toBe(2)
    expect(b.remaining_days).toBe(8.77)
  })
  it('nobody gets a balance the owner did not set', async () => {
    expect(await loadLeaveBalances('b1', undefined, NOW)).toEqual([])
    expect((await runLeaveAccrual('b1', NOW)).updated).toBe(0)
  })
  it('part-time with no day length: hours are shown, the days balance is left alone, and the job says why it skipped', async () => {
    await setLeaveBalance('b1', 'pat', 'annual', 3, NOW, '2026-12-07')
    const [b] = await loadLeaveBalances('b1', 'pat', NOW)
    expect(b.built_up_hours).toBe(0.47)     // 6 approved hours / 13 = 0.4615 → up; the 6 waiting hours are not counted
    expect(b.built_up_days).toBeNull()
    expect(b.remaining_days).toBe(3)
    const run = await runLeaveAccrual('b1', NOW)
    expect(run.skipped[0].why).toMatch(/Agreed weekly hours are not set|Usual day length/)
    // The owner says a usual day is 6 hours: now it is in days.
    expect('hr' in await patchHr('b1', 'pat', { day_hours: 6 })).toBe(true)
    expect((await loadLeaveBalances('b1', 'pat', NOW))[0].built_up_days).toBe(0.08)
  })
  it('the nightly job keeps the same number, changes nothing on a second run, and never touches the owner’s figure', async () => {
    await setLeaveBalance('b1', 'ana', 'annual', 10, NOW, '2026-12-07')
    await setLeaveBalance('b1', 'ana', 'sick', 4, NOW, '2026-12-07')
    const first = await runLeaveAccrual('b1', NOW)
    expect(first.updated).toBe(2)
    const rows = rowsOf('staff_leave_balances')
    expect(rows.find(r => r.leave_type === 'annual')).toMatchObject({ opening_balance_days: 10, accrued_days: 0.77, taken_days: 0 })
    expect(rows.find(r => r.leave_type === 'sick')).toMatchObject({ opening_balance_days: 4, accrued_days: 0.39 })
    expect(await runLeaveAccrual('b1', NOW)).toMatchObject({ updated: 0, unchanged: 2 })
    // Stored and live are the same number, never added together.
    expect((await loadLeaveBalances('b1', 'ana', NOW)).find(b => b.leave_type === 'annual')!.accrued_days).toBe(10.77)
    expect(rowsOf('staff_leave')).toHaveLength(1)   // the old job's negative rows are gone for good
  })
  it('the owner view carries the working and the dollars', async () => {
    await setLeaveBalance('b1', 'ana', 'annual', 10, NOW, '2026-12-07')
    const o = await loadLeaveOverview('b1', NOW)
    expect(o.working['anaannual'].lines.map(l => l.ordinary)).toEqual([38, 38])
    expect(o.liability.people[0].hours).toBe(66.66)      // 8.77 days × 7.6 h, rounded up
    expect(o.liability.total_cents).toBe(199980)         // at $30 an hour
  })
  it('a failed read is an error, not an empty balance', async () => {
    await setLeaveBalance('b1', 'ana', 'annual', 10, NOW, '2026-12-07')
    state.fail = (t, op) => (t === 'pos_timesheets' && op === 'select' ? 'connection reset' : null)
    await expect(loadLeaveBalances('b1', 'ana', NOW)).rejects.toThrow('pos_timesheets read failed')
  })
  it('the old test still holds: no live figure means the stored one is used', () => {
    const b = { staff_member_id: 'ana', leave_type: 'annual', year: 2026, opening_balance_days: 12, accrued_days: 1.5, adjusted_days: 0, taken_days: 0, created_at: '2026-12-01T00:00:00Z' }
    expect(balancesFrom([b], [])[0].remaining_days).toBe(13.5)
    expect(balancesFrom([b], [], new Map([['anaannual', { days: 2, hours: 15.2 }]]))[0].remaining_days).toBe(14)
  })
})

describe('the owner’s team rules and per-person settings', () => {
  beforeEach(() => reset({ staff_members: [{ id: 'ana', business_id: 'b1', first_name: 'Ana', last_name: 'Lee', custom_fields: { shirt: 'M' }, updated_at: '2026-12-01T00:00:00Z' }] }))
  it('everything is off or empty until set, and a save keeps what it did not touch', async () => {
    expect(await loadTeamRules('b1')).toEqual({ leave_blackouts: [], timesheet_auto_approve: false, timesheet_tolerance_min: 0, labour_target_pct: null, outlet_budget_cents: {}, schedule_priority: 'balanced', block_lapsed: false, block_rest: false, block_over_38: false, block_training: false, swap_auto: false, swap_auto_max_cents: 0, tell_owner_late: false })   // parity rows 4, 19, 27 and 62 added the last seven
    await saveTeamRules('b1', { leave_blackouts: [{ id: 'x', from: '2026-12-20', to: '2026-12-26', reason: 'Christmas' }] })
    const r = await saveTeamRules('b1', { labour_target_pct: 28 })
    expect(r.leave_blackouts).toHaveLength(1)
    expect(r.labour_target_pct).toBe(28)
    expect(rowsOf('agent_settings')[0]).toMatchObject({ agent_type: 'team_rules', enabled: false })   // data, not an agent
  })
  it('refuses nonsense rather than storing it', () => {
    expect(normaliseTeamRules({ leave_blackouts: [{ from: '2026-12-26', to: '2026-12-20' }, { from: 'soon', to: 'later' }], timesheet_tolerance_min: 500, labour_target_pct: 0 })).toMatchObject({ leave_blackouts: [], timesheet_tolerance_min: 30, labour_target_pct: null })
  })
  it('a person’s settings merge into custom_fields without losing what was there', async () => {
    await patchHr('b1', 'ana', { day_hours: 6 })
    await patchHr('b1', 'ana', { week_hours: 24 })
    const cf = rowsOf('staff_members')[0].custom_fields as Record<string, unknown>
    expect(cf.shirt).toBe('M')
    expect(readHr(cf)).toMatchObject({ day_hours: 6, week_hours: 24, permissions: [] })
    expect(await patchHr('b1', 'nobody', { day_hours: 6 })).toMatchObject({ status: 404 })
  })
})
