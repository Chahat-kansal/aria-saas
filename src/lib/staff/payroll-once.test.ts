import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-7 — hours are paid once. The real routes and the real pay-run builder against the fake database that refuses what
 * production refuses (team3-fake-db.ts).
 *
 * THE FAULT, shown before the fix (25 Dec 2026): on the code as it stood, "two pay runs over the same dates" made two
 * runs with the same four timesheets, both approved, and year-to-date was added twice.
 *
 * MUTATION CHECKS (each guard taken out in turn, the named test went red). Results are in the TEAM-7 money report.
 *   M1 build: `const timesheets = (approvedSheets ?? [])` without the filter              → "a late timesheet…", "two pay runs over the same dates…"
 *   M2 save, look before: drop `if (before.count) return …` in savePayrollRunChecked      → "saving looks again…"
 *   M3 save, look after: drop the `if (after.count) { … }` block                          → "two saves at the same moment…"
 *   M4 approve, look before: drop `if (clash.count) return …` before the flip             → "two runs that already share hours…", "PATCH refuses too" (stayed GREEN at first: the look-after
 *      caught it with the same answer. The two tests now also assert nothing was written, and M4 goes red.)
 *   M5 approve, look after: drop the block after the flip                                 → "two approvals at the same moment…"
 *   M6 dead runs: make isLiveRun always true                                              → "a cancelled run lets go…", "a cancelled run cannot be approved"
 *   M7 cancel route: let it cancel an approved run                                        → "an approved run cannot be cancelled"
 *   M8 approve: drop the `!isLiveRun(opts.currentStatus)` refusal                          → "a cancelled run cannot be approved"
 *   M9 runsAround: drop the throw on a failed read                                         → "a run that cannot be read stops the pay run"
 * Job 3 (paid leave and regular pay items):
 *   M10 pay-extras-load: never skip a held day of leave (`held.has(leaveKey…)` → false)    → "a second run for a late timesheet…", "with no new hours…", "leave that runs past…"
 *   M11 pay-extras-load: never skip a held per-pay item (`hit` always undefined)           → "a second run for a late timesheet…"
 *   M12 keysOf: leave and item keys not made (timesheets only)                             → the same three, and "saving and approving look again…"
 *   M13 item keys made for per-hour allowances too                                         → "a second run for a late timesheet…" (the hourly allowance must follow the new hours)"
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))

import { reset, rowsOf, state } from './team3-fake-db'
import { buildPayrollRun, buildPayrollRunChecked, savePayrollRun, savePayrollRunChecked } from './payroll'
import { allLeftOutWords, approveRefusedWords, clashes, heldBy, isLiveRun, leftOutWords, type RunRow } from './payroll-once'
import { POST as makeRun } from '@/app/api/staff/payroll/route'
import { POST as approveRun } from '@/app/api/staff/payroll/approve/route'
import { PATCH as approveById } from '@/app/api/staff/payroll/[id]/route'
import { POST as cancelRun } from '@/app/api/staff/payroll/[id]/cancel/route'

type H = (req: Request, ctx?: unknown) => Promise<Response>
const call = async (h: unknown, method: string, body?: unknown, ctx?: unknown) => {
  const res = await (h as H)(new Request('http://t/x', { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), ctx)
  return { status: res.status, json: await res.json() as Record<string, unknown> }
}
const WEEK = { period_start: '2026-12-14', period_end: '2026-12-20' }
// Melbourne is UTC+11 in December.
const at = (day: number, hhmm: string) => new Date(Date.UTC(2026, 11, day, Number(hhmm.slice(0, 2)) - 11, Number(hhmm.slice(3)))).toISOString()
const SAM = '00000000-0000-4000-8000-0000000000a1', KIT = '00000000-0000-4000-8000-0000000000a2'
const sheet = (id: string, who: string, d: number) => ({ id, business_id: 'b1', staff_member_id: who, staff_name: who === SAM ? 'Sam Ortiz' : 'Kit Lane', clock_in: at(d, '09:00'), clock_out: at(d, '14:00'), break_minutes: 0, break_type: 'unpaid', hours_worked: 5, pay_rate_cents: 3500, total_pay_cents: 17500, approved: true, status: 'approved', allowances: [] })
const person = (id: string, first: string, last: string) => ({ id, business_id: 'b1', user_id: null, first_name: first, last_name: last, position: 'Barista', status: 'active', end_date: null, employment_type: 'casual', pay_type: 'hourly', pay_rate_cents: 3500, pay_frequency: 'weekly', tax_free_threshold: true, superannuation_rate: 12, custom_fields: {}, ytd_gross_cents: 0, ytd_tax_cents: 0, ytd_super_cents: 0 })
const runs = () => rowsOf('payroll_runs')
const sheetsOn = (run: Record<string, unknown>) => (run.line_items as Array<{ timesheet_ids: string[] }>).flatMap(l => l.timesheet_ids).sort()
const ytd = (id: string) => Number(rowsOf('staff_members').find(m => m.id === id)!.ytd_gross_cents)
const ALL = ['t140', 't141', 't150', 't151']

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-21T01:00:00Z'))
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Sip Cafe', industry: 'cafe', business_state: 'VIC', timezone: 'Australia/Melbourne' }],
    staff_members: [person(SAM, 'Sam', 'Ortiz'), person(KIT, 'Kit', 'Lane')],
    pos_timesheets: [14, 15].flatMap(d => [SAM, KIT].map((who, i) => sheet(`t${d}${i}`, who, d))),
  })
})

describe('hours are paid once: making a pay run', () => {
  it('two pay runs over the same dates: the second is refused in words, and one run exists', async () => {
    const first = await call(makeRun, 'POST', WEEK)
    expect(first).toMatchObject({ status: 201, json: { line_count: 2, left_out_count: 0, left_out: [], notice: null } })
    const second = await call(makeRun, 'POST', WEEK)
    expect(second.status).toBe(422)
    expect(second.json.error).toBe('No pay run was made: every approved timesheet in these dates is already in the pay run for 14 Dec to 20 Dec (not approved yet). Hours are only paid once. To make it again, cancel the one that is not approved yet first.')
    expect(second.json).toMatchObject({ left_out_count: 4, left_out: [{ run_id: first.json.run_id, status: 'draft', period_start: '2026-12-14', period_end: '2026-12-20', timesheet_count: 4 }] })
    expect(runs()).toHaveLength(1)
    expect(sheetsOn(runs()[0])).toEqual(ALL)
  })

  it('both cannot be approved, and year-to-date is added once', async () => {
    const first = await call(makeRun, 'POST', WEEK)
    await call(makeRun, 'POST', WEEK)
    expect((await call(approveRun, 'POST', { run_id: first.json.run_id })).status).toBe(200)
    const gross = Number((runs()[0].line_items as Array<{ staff_member_id: string; gross_pay_cents: number }>).find(l => l.staff_member_id === SAM)!.gross_pay_cents)
    expect(gross).toBeGreaterThan(0)
    expect(runs().filter(r => r.status === 'approved')).toHaveLength(1)
    expect(ytd(SAM)).toBe(gross)
    // After approval the words name an approved run, and there is nothing to cancel.
    expect((await call(makeRun, 'POST', WEEK)).json.error).toBe('No pay run was made: every approved timesheet in these dates is already in the pay run for 14 Dec to 20 Dec (approved). Hours are only paid once.')
  })

  it('a late timesheet gets its own run: only the new hours, and the answer says what was left out and why', async () => {
    const first = await call(makeRun, 'POST', WEEK)
    await call(approveRun, 'POST', { run_id: first.json.run_id })
    rowsOf('pos_timesheets').push(sheet('late', SAM, 16))
    const second = await call(makeRun, 'POST', WEEK)
    expect(second).toMatchObject({ status: 201, json: { line_count: 1, left_out_count: 4, notice: '4 timesheets were left out because they are already in the pay run for 14 Dec to 20 Dec (approved). Hours are only paid once.' } })
    const made = runs().find(r => r.id === second.json.run_id)!
    expect(sheetsOn(made)).toEqual(['late'])
    expect(made.notes).toBe(second.json.notice)
    expect(Number(made.total_gross_cents)).toBe(Number((runs()[0].line_items as Array<{ staff_member_id: string; gross_pay_cents: number }>).find(l => l.staff_member_id === SAM)!.gross_pay_cents) / 2)
    // buildPayrollRun (the old name, still used by other code) leaves them out too.
    expect((await buildPayrollRun('b1', WEEK.period_start, WEEK.period_end)).flatMap(l => l.timesheet_ids)).toEqual([])
  })

  it('a cancelled run lets go of its timesheets; a rejected one too', async () => {
    const first = await call(makeRun, 'POST', WEEK)
    expect((await call(cancelRun, 'POST', undefined, { params: { id: first.json.run_id } })).json).toEqual({ ok: true, status: 'cancelled', freed: { timesheets: 4, leave_days: 0, pay_items: 0 } })
    const again = await call(makeRun, 'POST', WEEK)
    expect(again).toMatchObject({ status: 201, json: { line_count: 2, left_out_count: 0 } })
    runs().find(r => r.id === again.json.run_id)!.status = 'rejected'
    expect((await buildPayrollRunChecked('b1', WEEK.period_start, WEEK.period_end)).left_out.count).toBe(0)
  })

  it('a run in other dates does not hold these hours', async () => {
    runs().push({ id: 'old', business_id: 'b1', period_start: '2026-11-02', period_end: '2026-11-08', status: 'approved', line_items: [{ timesheet_ids: ['x1'] }] })
    expect(await call(makeRun, 'POST', WEEK)).toMatchObject({ status: 201, json: { left_out_count: 0 } })
  })

  it('a run that cannot be read stops the pay run; it is not treated as "nothing paid yet"', async () => {
    state.fail = (table, op) => (table === 'payroll_runs' && op === 'select' ? 'connection lost' : null)
    await expect(buildPayrollRun('b1', WEEK.period_start, WEEK.period_end)).rejects.toThrow(/payroll_runs read failed/)
  })
})

describe('hours are paid once: saving looks again', () => {
  it('saving looks again: a run saved since this one was worked out refuses it', async () => {
    const { lines } = await buildPayrollRunChecked('b1', WEEK.period_start, WEEK.period_end)
    runs().push({ id: 'rival', business_id: 'b1', ...WEEK, status: 'draft', line_items: [{ timesheet_ids: ['t140'] }] })
    const saved = await savePayrollRunChecked('b1', 'u-owner', WEEK.period_start, WEEK.period_end, lines)
    expect(saved).toMatchObject({ refused: 'This pay run was not saved: 1 timesheet on it is already in the pay run for 14 Dec to 20 Dec (not approved yet). Hours are only paid once. Make the pay run again.', clash: { count: 1, timesheet_ids: ['t140'] } })
    expect(runs().map(r => r.id)).toEqual(['rival'])
    expect(await savePayrollRun('b1', 'u-owner', WEEK.period_start, WEEK.period_end, lines)).toBeNull()   // the old name answers null, as it does for any failure
  })

  it('two saves at the same moment: the one that sees the other takes itself back, kept and marked cancelled', async () => {
    const { lines } = await buildPayrollRunChecked('b1', WEEK.period_start, WEEK.period_end)
    // The rival lands between this save's look-before and its write.
    state.fail = (table, op) => { if (table === 'payroll_runs' && op === 'insert' && !runs().some(r => r.id === 'rival')) runs().push({ id: 'rival', business_id: 'b1', ...WEEK, status: 'draft', line_items: [{ timesheet_ids: ALL }] }); return null }
    const saved = await savePayrollRunChecked('b1', 'u-owner', WEEK.period_start, WEEK.period_end, lines)
    expect(saved).toMatchObject({ refused: expect.stringMatching(/another pay run for the same hours was being made at the same moment/) })
    expect(runs().filter(r => isLiveRun(r.status)).map(r => r.id)).toEqual(['rival'])
    expect(runs().find(r => r.id !== 'rival')).toMatchObject({ status: 'cancelled' })
  })

  it('the route says the refusal as 409 with the words', async () => {
    state.fail = (table, op) => { if (table === 'payroll_runs' && op === 'insert' && !runs().some(r => r.id === 'rival')) runs().push({ id: 'rival', business_id: 'b1', ...WEEK, status: 'draft', line_items: [{ timesheet_ids: ALL }] }); return null }
    const res = await call(makeRun, 'POST', WEEK)
    expect(res.status).toBe(409)
    expect(res.json).toMatchObject({ error: expect.stringMatching(/Hours are only paid once/), left_out_count: 4 })
  })
})

describe('hours are paid once: approving looks again', () => {
  // Two runs sharing hours cannot be made any more; rows like these could only be older than the fix, or made by hand.
  const twoRuns = async () => {
    const { lines } = await buildPayrollRunChecked('b1', WEEK.period_start, WEEK.period_end)
    for (const id of ['00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e2']) runs().push({ id, business_id: 'b1', ...WEEK, status: 'draft', line_items: lines })
    return { a: runs()[0].id as string, b: runs()[1].id as string, gross: lines.find(l => l.staff_member_id === SAM)!.gross_pay_cents }
  }

  it('two runs that already share hours: the first approves, the second is refused in words, year-to-date added once', async () => {
    const { a, b, gross } = await twoRuns()
    expect((await call(approveRun, 'POST', { run_id: a })).status).toBe(200)
    state.log.length = 0
    const second = await call(approveRun, 'POST', { run_id: b })
    expect(second.status).toBe(409)
    // Refused before anything was written: the run never said "approved", even for a moment. (Without this line the
    // look-after would hide a missing look-before: mutation M4 stayed green the first time it was run.)
    expect(state.log.filter(w => w.table === 'payroll_runs' && w.op === 'update')).toEqual([])
    expect(second.json.error).toBe('This pay run cannot be approved: 4 timesheets on it have already been paid in the pay run for 14 Dec to 20 Dec (approved). Hours are only paid once. Cancel this one and make the pay run again.')
    expect(runs().map(r => r.status)).toEqual(['approved', 'draft'])
    expect(ytd(SAM)).toBe(gross)
  })

  it('PATCH refuses too (the other approve button)', async () => {
    const { a, b, gross } = await twoRuns()
    expect((await call(approveById, 'PATCH', undefined, { params: { id: a } })).status).toBe(200)
    state.log.length = 0
    const second = await call(approveById, 'PATCH', undefined, { params: { id: b } })
    expect(state.log.filter(w => w.op === 'update')).toEqual([])   // no run flipped, no timesheet touched, no year-to-date
    expect(second).toMatchObject({ status: 409, json: { error: expect.stringMatching(/have already been paid in the pay run for 14 Dec to 20 Dec/) } })
    expect(ytd(SAM)).toBe(gross)
  })

  it('two approvals at the same moment: the one that sees the other takes its approval back before year-to-date', async () => {
    const { a, b } = await twoRuns()
    // The rival is approved between this approval's look-before and its own flip.
    state.fail = (table, op, payload) => { if (table === 'payroll_runs' && op === 'update' && payload[0]?.status === 'approved') runs().find(r => r.id === a)!.status = 'approved'; return null }
    const res = await call(approveRun, 'POST', { run_id: b })
    expect(res.status).toBe(409)
    expect(runs().find(r => r.id === b)).toMatchObject({ status: 'draft', approved_by: null, approved_at: null })
    expect(ytd(SAM)).toBe(0)
  })

  it('a cancelled run cannot be approved', async () => {
    const first = await call(makeRun, 'POST', WEEK)
    await call(cancelRun, 'POST', undefined, { params: { id: first.json.run_id } })
    const res = await call(approveRun, 'POST', { run_id: first.json.run_id })
    expect(res).toMatchObject({ status: 409, json: { error: 'This pay run was cancelled, so it cannot be approved. Make the pay run again.' } })
    expect(runs()[0].status).toBe('cancelled')
    expect(ytd(SAM)).toBe(0)
  })

  it('an approved run cannot be cancelled, and only the owner can cancel', async () => {
    const first = await call(makeRun, 'POST', WEEK)
    state.user = { id: 'u-someone-else' }
    expect((await call(cancelRun, 'POST', undefined, { params: { id: first.json.run_id } })).status).toBeGreaterThanOrEqual(400)
    expect(runs()[0].status).toBe('draft')
    state.user = { id: 'u-owner' }
    await call(approveRun, 'POST', { run_id: first.json.run_id })
    expect(await call(cancelRun, 'POST', undefined, { params: { id: first.json.run_id } })).toMatchObject({ status: 409, json: { error: 'This pay run has been approved, so it cannot be cancelled.' } })
    expect(runs()[0].status).toBe('approved')
  })
})

describe('paid leave and regular pay items are paid once (job 3)', () => {
  // Kit is full time with two days of annual leave in the week, a laundry allowance each pay, a tool allowance each hour
  // and an authorised deduction each pay.
  const ITEMS = [
    { id: 'a1', kind: 'allowance', label: 'Laundry', cents: 500, per: 'pay', super: true },
    { id: 'h1', kind: 'allowance', label: 'Tools', cents: 100, per: 'hour', super: false },
    { id: 'd1', kind: 'deduction', label: 'Staff meals', cents: 1500, per: 'pay', authorised_on: '2026-12-01', paid_to: 'Sip Cafe' },
  ]
  type Line = { staff_member_id: string; leave_items?: Array<{ cents: number; dates?: string[]; leave_id?: string }>; allowance_items?: Array<{ label: string; cents: number }>; deduction_items?: Array<{ label: string }>; pay_notes?: string[]; timesheet_ids: string[] }
  const kitOn = (run: Record<string, unknown>) => (run.line_items as Line[]).find(l => l.staff_member_id === KIT)
  beforeEach(() => {
    Object.assign(rowsOf('staff_members').find(m => m.id === KIT)!, { employment_type: 'full_time', pay_rate_cents: 3000, custom_fields: { hr: { pay_items: ITEMS } } })
    rowsOf('staff_leave').push({ id: 'lv', business_id: 'b1', staff_id: KIT, leave_type: 'annual', start_date: '2026-12-17', end_date: '2026-12-18', days_taken: 2, status: 'approved' })
  })

  it('the first run pays the leave, the allowances and the deduction, and writes down exactly what it paid', async () => {
    const first = await call(makeRun, 'POST', WEEK)
    expect(first).toMatchObject({ status: 201, json: { left_out_count: 0, left_out_leave_days: 0, left_out_pay_items: 0, notice: null } })
    const kit = kitOn(runs()[0])!
    expect(kit.leave_items).toEqual([{ leave_type: 'annual', hours: 15.2, cents: 45600, leave_id: 'lv', dates: ['2026-12-17', '2026-12-18'] }])
    expect(kit.allowance_items).toEqual([{ label: 'Laundry', cents: 500, super: true, id: 'a1', per: 'pay' }, { label: 'Tools', cents: 1000, super: false, id: 'h1', per: 'hour' }])
    expect(kit.deduction_items).toEqual([{ label: 'Staff meals', cents: 1500, paid_to: 'Sip Cafe', id: 'd1' }])
  })

  it('a second run for a late timesheet pays the new hours only: no leave again, no laundry again, no deduction again', async () => {
    const first = await call(makeRun, 'POST', WEEK)
    await call(approveRun, 'POST', { run_id: first.json.run_id })
    rowsOf('pos_timesheets').push(sheet('late', KIT, 16))
    const second = await call(makeRun, 'POST', WEEK)
    expect(second).toMatchObject({ status: 201, json: { line_count: 1, left_out_count: 4, left_out_leave_days: 2, left_out_pay_items: 2 } })
    expect(second.json.notice).toBe('4 timesheets, 2 days of paid leave and 2 regular allowances or deductions were left out because they are already in the pay run for 14 Dec to 20 Dec (approved). Each is only paid once.')
    const kit = kitOn(runs().find(r => r.id === second.json.run_id)!)!
    expect(kit.timesheet_ids).toEqual(['late'])
    expect(kit.leave_items).toBeUndefined()
    expect(kit.allowance_items).toEqual([{ label: 'Tools', cents: 500, super: false, id: 'h1', per: 'hour' }])   // the hourly one follows the 5 new hours
    expect(kit.deduction_items).toBeUndefined()
    expect(kit.pay_notes).toEqual([
      'Laundry was left out: it is already on the pay run for 14/12 to 20/12 (approved). A regular allowance is paid once for the same dates.',
      'Staff meals was left out: it is already on the pay run for 14/12 to 20/12 (approved). A regular deduction is taken once for the same dates.',
      '2 days of annual leave were left out: they are already in the pay run for 14/12 to 20/12 (approved). Leave is paid once.',
    ])
  })

  it('with no new hours, a second run is not made for the leave alone, and the words say why', async () => {
    await call(makeRun, 'POST', WEEK)
    rowsOf('pos_timesheets').length = 0   // as if there had been leave only
    runs()[0].line_items = (runs()[0].line_items as Line[]).map(l => ({ ...l, timesheet_ids: [] }))
    const second = await call(makeRun, 'POST', WEEK)
    expect(second.status).toBe(422)
    expect(second.json.error).toBe('No pay run was made: there are no approved timesheets left to pay in these dates, and 2 days of paid leave are already in the pay run for 14 Dec to 20 Dec (not approved yet). Each is only paid once. To make it again, cancel the one that is not approved yet first.')
    expect(runs()).toHaveLength(1)
  })

  it('leave that runs past the first run: only the days not yet paid are paid, in proportion', async () => {
    Object.assign(rowsOf('staff_leave')[0], { end_date: '2026-12-22', days_taken: 4 })   // Thu 17, Fri 18, Mon 21, Tue 22
    await call(makeRun, 'POST', WEEK)
    expect(kitOn(runs()[0])!.leave_items![0]).toMatchObject({ dates: ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'] })
    const paidFirst = kitOn(runs()[0])!.leave_items![0].cents
    // A run whose dates overlap the first by two days.
    const { lines, left_out } = await buildPayrollRunChecked('b1', '2026-12-19', '2026-12-25')
    const kit = lines.find(l => l.staff_member_id === KIT)!
    expect(left_out.leave_days).toBe(2)                                   // the 19th and 20th are already paid
    expect(kit.leave_items![0].dates).toEqual(['2026-12-21', '2026-12-22'])
    // 4 days over 6 calendar days: the first run paid 4 of the 6 parts, this one pays the other 2. Together: the whole leave, once.
    expect(paidFirst + kit.leave_items![0].cents).toBe(Math.round(4 * 7.6 * 3000))
  })

  it('a run in the next week still gets its own laundry allowance and deduction', async () => {
    const first = await call(makeRun, 'POST', WEEK)
    await call(approveRun, 'POST', { run_id: first.json.run_id })
    rowsOf('pos_timesheets').push({ ...sheet('next', KIT, 22) })
    const { lines, left_out } = await buildPayrollRunChecked('b1', '2026-12-21', '2026-12-27')
    const kit = lines.find(l => l.staff_member_id === KIT)!
    expect(left_out.pay_items ?? 0).toBe(0)
    expect(kit.allowance_items!.map(a => a.label)).toEqual(['Laundry', 'Tools'])
    expect(kit.deduction_items!.map(d => d.label)).toEqual(['Staff meals'])
  })

  it('saving and approving look again for leave and pay items, not only timesheets', async () => {
    // Two runs holding the same leave day and the same laundry allowance, and no timesheet in common (made by hand: the builder no longer makes them).
    const mk = (id: string, sheets: string[]) => ({ id, business_id: 'b1', ...WEEK, status: 'draft', line_items: [{ staff_member_id: KIT, staff_name: 'Kit Lane', gross_pay_cents: 100, tax_withheld_cents: 0, super_cents: 0, timesheet_ids: sheets, leave_items: [{ leave_type: 'annual', hours: 7.6, cents: 22800, leave_id: 'lv', dates: ['2026-12-17'] }], allowance_items: [{ label: 'Laundry', cents: 500, super: true, id: 'a1', per: 'pay' }] }] })
    const A = '00000000-0000-4000-8000-0000000000f1', B = '00000000-0000-4000-8000-0000000000f2'
    runs().push(mk(A, ['t140']), mk(B, ['t141']))
    expect((await call(approveRun, 'POST', { run_id: A })).status).toBe(200)
    state.log.length = 0
    const second = await call(approveRun, 'POST', { run_id: B })
    expect(second.status).toBe(409)
    expect(second.json.error).toBe('This pay run cannot be approved: 1 day of paid leave and 1 regular allowance or deduction on it have already been paid in the pay run for 14 Dec to 20 Dec (approved). Each is only paid once. Cancel this one and make the pay run again.')
    expect(state.log.filter(w => w.op === 'update')).toEqual([])
    // Saving a third with the same leave day is refused as well.
    const saved = await savePayrollRunChecked('b1', 'u-owner', WEEK.period_start, WEEK.period_end, mk('x', []).line_items as never)
    expect(saved).toMatchObject({ refused: expect.stringMatching(/1 day of paid leave and 1 regular allowance or deduction on it are already in/) })
    expect(runs()).toHaveLength(2)
  })
})

describe('the rule itself', () => {
  const run = (id: string, status: string, ids: string[]): RunRow => ({ id, status, period_start: '2026-12-14', period_end: '2026-12-20', line_items: [{ timesheet_ids: ids }] })
  it('only cancelled and rejected runs let go', () => {
    expect(['draft', 'approved', 'paid', '', null, undefined].map(isLiveRun)).toEqual([true, true, true, true, true, true])
    expect(['cancelled', 'rejected', ' Cancelled '].map(isLiveRun)).toEqual([false, false, false])
  })
  it('an approved run is the reason given when a draft holds the same timesheet', () => {
    const held = heldBy([run('d', 'draft', ['t1']), run('a', 'approved', ['t1', 't2']), run('c', 'cancelled', ['t3'])])
    expect(held.get('t1')!.run_id).toBe('a')
    expect(held.has('t3')).toBe(false)
    expect(heldBy([run('d', 'draft', ['t1'])], { approvedOnly: true }).size).toBe(0)
    expect(heldBy([run('d', 'draft', ['t1'])], { exceptRunId: 'd' }).size).toBe(0)
  })
  it('the words count properly and say nothing when nothing was left out', () => {
    const one = clashes(['t1', 't9'], heldBy([run('a', 'approved', ['t1'])]))
    expect(one).toMatchObject({ count: 1, timesheet_ids: ['t1'] })
    expect(leftOutWords(one)).toBe('1 timesheet was left out because it is already in the pay run for 14 Dec to 20 Dec (approved). Hours are only paid once.')
    expect(leftOutWords(clashes(['t9'], new Map()))).toBe('')
    expect(allLeftOutWords(one)).not.toMatch(/cancel/)
    expect(approveRefusedWords(one)).toMatch(/1 timesheet on it has already been paid/)
  })
})
