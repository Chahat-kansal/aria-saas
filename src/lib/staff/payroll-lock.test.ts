import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-7 jobs 8 and 9 (bars 25, 26, 27) — the applied pay schema in use: the paid mark on timesheets, the change table, staff
 * confirm, closing a pay period, the lock, and corrections. Real routes, against the fake database that refuses what
 * production refuses (columns read from production 25 Dec 2026).
 *
 * Dollar figures are the engine's own (self-consistency), never Fair Work figures.
 *
 * MUTATION CHECKS (each run; results in the TEAM-7 report 4):
 *   C1 claim: drop `.is(col, null)` (take a timesheet another run holds)               C2 approve: skip the claim
 *   C3 approve: do not take marks off when refused                                     C4 build: ignore the paid mark
 *   K1 PATCH: no lock question        K2 DELETE: no lock question                      K3 POST: no lock question
 *   K4 close: do not ask for approval first                                            K5 close: no second look
 *   K6 close: allowed before the period is over                                        K7 a change keeps the old confirmation
 *   E1 edit rows not written          E2 removal leaves no record
 *   R1 correction with no reason allowed    R2 correction on an open week allowed      R3 correction not in gross
 *   R4 correction not marked at approval    R5 a correction on another run is not seen  R6 a correction that lowers pay is taken off
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
const portal = vi.hoisted(() => ({ me: null as null | { business_id: string; staff_member_id: string } }))
vi.mock('@/lib/staff/portal', () => ({ resolvePortalIdentity: async () => portal.me }))

import { reset, rowsOf, state } from './team3-fake-db'
import { buildPayrollRunChecked } from './payroll'
import type { Timecard } from './timesheet-card'
import { POST as makeRun } from '@/app/api/staff/payroll/route'
import { POST as approveRun } from '@/app/api/staff/payroll/approve/route'
import { PATCH as approveById } from '@/app/api/staff/payroll/[id]/route'
import { POST as cancelRun } from '@/app/api/staff/payroll/[id]/cancel/route'
import { GET as runPayslips } from '@/app/api/staff/payroll/[id]/payslips/route'
import { PATCH as editSheet, DELETE as removeSheet } from '@/app/api/staff/timesheets/[id]/route'
import { DELETE as removeSheet2, POST as addSheet } from '@/app/api/staff/timesheets/route'
import { GET as review, POST as approveSheets } from '@/app/api/staff/timesheets/review/route'
import { GET as cardGet } from '@/app/api/staff/timesheets/timecard/route'
import { POST as closeWeek } from '@/app/api/staff/timesheets/period/route'
import { POST as correct } from '@/app/api/staff/timesheets/corrections/route'
import { POST as confirmWeek } from '@/app/api/staff/portal/timesheets/confirm/route'

type H = (req: Request, ctx?: unknown) => Promise<Response>
const call = async (h: unknown, method: string, body?: unknown, id?: string, url = '/x') => {
  const res = await (h as H)(new Request('http://t' + url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), id ? { params: { id } } : undefined)
  return { status: res.status, json: await res.json() as Record<string, unknown> }
}
// Two weeks: Mon 7 Dec and Mon 14 Dec 2026. Melbourne is UTC+11. Today is Tue 22 Dec.
const at = (day: number, hhmm: string) => new Date(Date.UTC(2026, 11, day, Number(hhmm.slice(0, 2)) - 11, Number(hhmm.slice(3)))).toISOString()
const W1 = { period_start: '2026-12-07', period_end: '2026-12-13' }, W2 = { period_start: '2026-12-14', period_end: '2026-12-20' }
const U = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const SAM = U(1), KIT = U(2), S1 = U(11), S2 = U(12), K1 = U(13), S3 = U(14)
const person = (id: string, first: string, last: string, over: Record<string, unknown> = {}) => ({ id, business_id: 'b1', user_id: null, first_name: first, last_name: last, position: 'Barista', status: 'active', end_date: null, employment_type: 'full_time', pay_type: 'hourly', pay_rate_cents: 3000, pay_frequency: 'weekly', tax_free_threshold: true, superannuation_rate: 12, custom_fields: {}, portal_enabled: false, ytd_gross_cents: 0, ytd_tax_cents: 0, ytd_super_cents: 0, ...over })
const sheet = (id: string, who: string, name: string, d: number, from: string, to: string | null, over: Record<string, unknown> = {}) => ({ id, business_id: 'b1', staff_member_id: who, staff_name: name, clock_in: at(d, from), clock_out: to ? at(d, to) : null, break_minutes: 0, break_type: 'unpaid', hours_worked: to ? Number(to.slice(0, 2)) - Number(from.slice(0, 2)) : null, pay_rate_cents: 3000, total_pay_cents: 0, approved: true, approved_by: 'u-boss', status: 'approved', allowances: [], updated_at: '2026-12-15T00:00:00Z', payroll_run_id: null, pay_period_id: null, staff_confirmed_at: null, ...over })
const sheets = () => rowsOf('pos_timesheets'), one = (id: string) => sheets().find(s => s.id === id)!
const runs = () => rowsOf('payroll_runs'), fixes = () => rowsOf('pay_corrections'), edits = () => rowsOf('timesheet_edits')
const ytd = (id: string) => Number(rowsOf('staff_members').find(m => m.id === id)!.ytd_gross_cents)
const close = (week = '2026-12-07') => call(closeWeek, 'POST', { week_start: week })
const card = async (who = SAM, week = '2026-12-07') => (await call(cardGet, 'GET', undefined, undefined, `/x?week_start=${week}&staff=${who}`)).json as unknown as Timecard

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T01:00:00Z')); portal.me = null
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Sip Cafe', abn: '1', industry: 'liquor store', business_state: 'VIC', timezone: 'Australia/Melbourne' }],
    staff_members: [person(SAM, 'Sam', 'Ortiz'), person(KIT, 'Kit', 'Lane')],
    pos_timesheets: [sheet(S1, SAM, 'Sam Ortiz', 8, '09:00', '14:00'), sheet(S2, SAM, 'Sam Ortiz', 9, '09:00', '14:00'), sheet(K1, KIT, 'Kit Lane', 8, '09:00', '14:00'), sheet(S3, SAM, 'Sam Ortiz', 15, '09:00', '14:00')],
  })
})

describe('paid once, kept by the database too (job 8)', () => {
  it('approval marks each timesheet with the run that paid it, by either button; the hours\u2019 own approver is left alone', async () => {
    const a = await call(makeRun, 'POST', W1)
    expect(sheets().every(s => s.payroll_run_id === null)).toBe(true)   // a draft has paid nobody
    expect((await call(approveRun, 'POST', { run_id: a.json.run_id })).status).toBe(200)
    expect([S1, S2, K1].map(id => one(id).payroll_run_id)).toEqual([a.json.run_id, a.json.run_id, a.json.run_id])
    expect(one(S3).payroll_run_id).toBeNull()
    const b = await call(makeRun, 'POST', W2)
    expect((await call(approveById, 'PATCH', {}, String(b.json.run_id))).status).toBe(200)
    expect(one(S3)).toMatchObject({ payroll_run_id: b.json.run_id, approved_by: 'u-boss' })
  })

  it('a timesheet another run has taken refuses the approval: nothing flips, nobody\u2019s year-to-date moves, no mark is left', async () => {
    const a = await call(makeRun, 'POST', W1)
    // Taken at the last instant by an approval this run never saw (no pay lines to find it by): only the mark says so.
    runs().push({ id: U(90), business_id: 'b1', ...W1, status: 'approved', line_items: [] }); one(S2).payroll_run_id = U(90)
    const r = await call(approveRun, 'POST', { run_id: a.json.run_id })
    expect(r).toMatchObject({ status: 409, json: { error: 'This pay run cannot be approved: 1 timesheet on it has already been paid in another pay run, or is no longer there. Each is only paid once. Cancel this one and make the pay run again.' } })
    expect(runs().find(x => x.id === a.json.run_id)!.status).toBe('draft')
    expect(ytd(SAM)).toBe(0)
    expect(one(S1).payroll_run_id).toBeNull(); expect(one(S2).payroll_run_id).toBe(U(90))
  })

  it('a new run leaves out a timesheet the mark says is paid, even when no pay line names it', async () => {
    runs().push({ id: U(90), business_id: 'b1', period_start: '2026-10-01', period_end: '2026-10-07', status: 'approved', line_items: [] }); one(S1).payroll_run_id = U(90)
    const { lines, left_out } = await buildPayrollRunChecked('b1', W1.period_start, W1.period_end)
    expect(lines.flatMap(l => l.timesheet_ids).sort()).toEqual([S2, K1].sort())
    expect(left_out).toMatchObject({ count: 1, timesheet_ids: [S1], runs: [{ run_id: U(90), period_start: '2026-10-01', status: 'approved' }] })
  })

  it('two taps on Approve: the second changes nothing and takes no marks off', async () => {
    const a = await call(makeRun, 'POST', W1), id = String(a.json.run_id)
    // The first tap wins between this one's claim and its flip.
    state.fail = (table, op, p) => { if (table === 'payroll_runs' && op === 'update' && p[0]?.status === 'approved') runs().find(r => r.id === id)!.status = 'approved'; return null }
    expect((await call(approveRun, 'POST', { run_id: id })).status).toBe(409)
    expect(one(S1).payroll_run_id).toBe(id)
    expect(ytd(SAM)).toBe(0)
  })

  it('the pay split is stored on each pay line and adds up to it', async () => {
    await call(makeRun, 'POST', W1)
    for (const l of rowsOf('payroll_line_items')) expect((l.pay_lines as Array<{ cents: number }>).reduce((t, p) => t + p.cents, 0)).toBe(l.gross_pay_cents)
  })
})

describe('every change writes a row (job 8)', () => {
  beforeEach(() => { one(S1).approved = false; one(S1).status = 'pending' })
  it('an edit: one row per field, old and new, who, when, why; the timecard shows it once', async () => {
    const r = await call(editSheet, 'PATCH', { clock_out: '2026-12-08T15:00:00', break_minutes: 30, reason: 'Stayed for the delivery' }, S1)
    expect(r.status).toBe(200)
    expect(edits().map(e => [e.timesheet_id, e.staff_member_id, e.field, e.old_value, e.new_value, e.reason, e.edited_by, e.edited_by_name])).toEqual([
      [S1, SAM, 'clock_out', at(8, '14:00'), at(8, '15:00'), 'Stayed for the delivery', 'u-owner', 'The owner'], [S1, SAM, 'break_minutes', '0', '30', 'Stayed for the delivery', 'u-owner', 'The owner'],
    ])
    const text = 'The owner changed finish 14:00 to 15:00, break 0 to 30 min on 22/12/2026. Why: Stayed for the delivery'
    expect((await card()).history).toEqual([{ day: '2026-12-08', text }])
    // Only in the table (the entry on the timesheet lost): still shown.
    one(S1).allowances = []
    expect((await card()).history).toEqual([{ day: '2026-12-08', text }])
    // Only on the timesheet (a change from before the table): still shown.
    one(S1).allowances = [{ type: 'edit', at: '2026-12-10T00:00:00Z', was: { clock_in: at(8, '09:00'), clock_out: at(8, '13:00'), break_minutes: 0 }, now: { clock_in: at(8, '09:00'), clock_out: at(8, '14:00'), break_minutes: 0 } }]; edits().length = 0
    expect((await card()).history).toEqual([{ day: '2026-12-08', text: 'The owner changed finish 13:00 to 14:00 on 10/12/2026.' }])
  })
  it('hours added by hand write a row; a removal leaves its record behind, and is refused if the record cannot be kept', async () => {
    await call(addSheet, 'POST', { staff_member_id: SAM, clock_in: '2026-12-10T09:00:00', clock_out: '2026-12-10T12:00:00', reason: 'The clock was down' })
    expect(edits().at(-1)).toMatchObject({ field: 'added', staff_member_id: SAM, reason: 'The clock was down' })
    expect((await card()).history.map(h => h.text)).toEqual(['The owner added this by hand on 22/12/2026. Why: The clock was down'])
    state.fail = (t, op) => (t === 'timesheet_edits' && op === 'insert' ? 'disk full' : null)
    expect((await call(removeSheet, 'DELETE', undefined, S1)).json.error).toBe('Not deleted: the record of it could not be kept. Try again.')
    expect(state.log.some(l => l.op === 'delete')).toBe(false)
    state.fail = null
    await call(removeSheet, 'DELETE', undefined, S1)      // the fake refuses the delete itself; what matters is the record came first
    expect(edits().at(-1)).toMatchObject({ field: 'removed', old_value: '2026-12-08 09:00 to 14:00, 0 min break', edited_by: 'u-owner' })
    expect((await card()).history.map(h => h.text)).toContain('The owner removed this entry on 22/12/2026: 09:00 to 14:00, 0 min break.')
  })
})

describe('staff confirm (job 8)', () => {
  const confirm = () => call(confirmWeek, 'POST', { week_start: '2026-12-07' })
  it('marks only their own week; an unfinished shift is refused; a changed time takes the confirmation off', async () => {
    expect((await confirm()).status).toBe(401)
    portal.me = { business_id: 'b1', staff_member_id: SAM }
    expect((await card()).confirmed).toBe(false)
    expect((await confirm()).json).toMatchObject({ ok: true, confirmed: 2 })
    expect([one(S1), one(S2)].every(s => s.staff_confirmed_at)).toBe(true)
    expect([one(K1), one(S3)].some(s => s.staff_confirmed_at)).toBe(false)
    expect((await card()).confirmed).toBe(true)
    Object.assign(one(S1), { approved: false, status: 'pending' })
    await call(editSheet, 'PATCH', { clock_out: '2026-12-08T15:00:00', reason: 'x' }, S1)
    expect(one(S1).staff_confirmed_at).toBeNull()
    expect((await card()).confirmed).toBe(false)
    one(S1).clock_out = null
    expect((await confirm()).json.error).toMatch(/no finish time yet/)
  })
})

describe('close and lock (bar 25)', () => {
  it('closes only what is over, finished and approved, says what is not, and only for the owner', async () => {
    expect((await close('2026-12-21')).json.error).toBe('This pay period runs to 27/12/2026. It can be closed once that day is over.')
    Object.assign(one(S1), { approved: false }); Object.assign(one(S2), { clock_out: null, approved: false })
    expect(await close()).toMatchObject({ status: 409, json: { error: 'Not closed: 1 timesheet not approved yet and 1 timesheet with no finish time. Sort those out first, then close.' } })
    expect(rowsOf('pay_periods')).toEqual([])
    Object.assign(one(S1), { approved: true }); Object.assign(one(S2), { clock_out: at(9, '14:00'), approved: true })
    // A manager who may approve timesheets and run pay still may not close.
    Object.assign(rowsOf('staff_members').find(m => m.id === KIT)!, { user_id: 'u-kit', portal_enabled: true, custom_fields: { hr: { permissions: ['approve_timesheets', 'run_pay'] } } })
    state.user = { id: 'u-kit' }
    expect((await close()).status).toBe(403)
    expect((await call(correct, 'POST', { staff_member_id: SAM, date: '2026-12-08', out: '17:00', reason: 'x' })).status).toBe(403)
    state.user = { id: 'u-owner' }
    expect((await close()).json).toMatchObject({ ok: true, period: { from: '2026-12-07', to: '2026-12-13', state: 'closed' } })
    expect(rowsOf('pay_periods')).toMatchObject([{ business_id: 'b1', period_start: '2026-12-07', period_end: '2026-12-13', status: 'closed', closed_by: 'u-owner' }])
    expect([S1, S2, K1].every(id => one(id).pay_period_id === rowsOf('pay_periods')[0].id)).toBe(true)
    expect(one(S3).pay_period_id).toBeNull()
    expect((await close()).status).toBe(200)                       // closing again changes nothing
    expect(rowsOf('pay_periods')).toHaveLength(1)
    expect((await call(review, 'GET', undefined, undefined, '/x?week_start=2026-12-07')).json.period).toMatchObject({ state: 'closed', can_close: true })
  })

  it('hours added in the very moment of closing: the period opens again rather than lock them away unseen', async () => {
    state.fail = (t, op) => { if (t === 'pay_periods' && op === 'insert') sheets().push(sheet(U(15), KIT, 'Kit Lane', 10, '09:00', '12:00', { approved: false })); return null }
    expect((await close()).json.error).toMatch(/^Not closed: 1 timesheet not approved yet/)
    expect(rowsOf('pay_periods')[0]).toMatchObject({ status: 'open', closed_at: null })
  })

  it('a closed week refuses an edit, a removal by either route, an added entry and a moved one, in words, and stores nothing', async () => {
    await close()
    const before = JSON.stringify(sheets()), words = 'The pay period 07/12/2026 to 13/12/2026 is closed and locked, so this cannot be changed. Make a correction instead: it is paid in the next pay run.'
    expect(await call(editSheet, 'PATCH', { break_minutes: 45 }, S1)).toMatchObject({ status: 409, json: { error: words, code: 'locked' } })
    expect((await call(removeSheet, 'DELETE', undefined, S1)).json.error).toBe(words)
    expect((await call(removeSheet2, 'DELETE', undefined, undefined, '/x?id=' + S1)).json.error).toBe(words)
    expect((await call(addSheet, 'POST', { staff_member_id: SAM, clock_in: '2026-12-10T09:00:00', clock_out: '2026-12-10T12:00:00' })).json.error).toBe(words)
    // The lock does not lean on "approved": a record un-approved behind its back is still locked.
    one(S2).approved = false
    expect((await call(editSheet, 'PATCH', { break_minutes: 45 }, S2)).json.error).toBe(words)
    one(S2).approved = true
    // An open timesheet of the next week cannot be moved into the closed one.
    Object.assign(one(S3), { approved: false }); const s3 = JSON.stringify(one(S3))
    expect((await call(editSheet, 'PATCH', { clock_in: '2026-12-10T09:00:00' }, S3)).json.error).toBe(words)
    expect(JSON.stringify(one(S3))).toBe(s3); one(S3).approved = true
    expect(JSON.stringify(sheets())).toBe(before)
    expect(edits()).toEqual([]); expect(state.log.some(l => l.op === 'delete')).toBe(false)
    const c = await card()
    expect(c.locked).toMatchObject({ from: '2026-12-07', to: '2026-12-13' }); expect(c.days[1].sheets[0].locked_why).toBe(words)
    // The next week is not locked.
    Object.assign(one(S3), { approved: false })
    expect((await call(editSheet, 'PATCH', { break_minutes: 15 }, S3)).status).toBe(200)
    expect((await call(approveSheets, 'POST', { week_start: '2026-12-14', ids: [S3] })).status).toBe(200)
  })

  it('hours paid in an approved run are locked with no period closed: "Lock all timesheets" really locks', async () => {
    const a = await call(makeRun, 'POST', W1); await call(approveRun, 'POST', { run_id: a.json.run_id })
    one(S1).approved = false      // even if something un-approves it
    expect((await call(editSheet, 'PATCH', { break_minutes: 45 }, S1)).json.error).toMatch(/^These hours have already been paid in an approved pay run/)
    expect((await call(removeSheet, 'DELETE', undefined, S2)).json.error).toMatch(/already been paid/)
  })
  it('a period that cannot be read refuses to guess', async () => {
    one(S1).approved = false; state.fail = t => (t === 'pay_periods' ? 'connection lost' : null)
    await expect(call(editSheet, 'PATCH', { break_minutes: 45 }, S1)).rejects.toThrow(/pay_periods read failed/)
    expect(one(S1).break_minutes).toBe(0)
  })
})

describe('corrections after closing (bar 26)', () => {
  const fix = (over: Record<string, unknown> = {}) => call(correct, 'POST', { staff_member_id: SAM, date: '2026-12-08', timesheet_id: S1, in: '09:00', out: '17:00', break_minutes: 0, reason: 'Stayed back to cover the close', ...over })

  it('needs a reason and a closed or paid day, keeps the old times, and is worth the engine\u2019s difference', async () => {
    expect(await fix()).toMatchObject({ status: 409, json: { error: 'This week is not closed yet and these hours have not been paid, so fix the timesheet itself.' } })
    await close()
    expect(await fix({ reason: '  ' })).toMatchObject({ status: 400, json: { error: 'Not saved: say why. A correction to a closed week always keeps its reason.' } })
    expect((await fix({ out: '14:00' })).json.error).toBe('Nothing was changed, so there is nothing to correct.')
    expect(fixes()).toEqual([]); expect(edits()).toEqual([])
    const before = JSON.stringify(one(S1)), r = await fix()
    expect(r.status).toBe(201)
    expect(JSON.stringify(one(S1))).toBe(before)                    // the closed value is not overwritten
    // 5 hours became 8 on a weekday, all before 6 pm, at $30.00: three more ordinary hours by the engine.
    expect(fixes()).toMatchObject([{ business_id: 'b1', staff_member_id: SAM, timesheet_id: S1, pay_period_id: rowsOf('pay_periods')[0].id, old_cents: 15000, new_cents: 24000, reason: 'Stayed back to cover the close', created_by: 'u-owner' }])
    expect(fixes()[0].paid_in_run_id ?? null).toBeNull()
    const c = await card()
    expect(c.corrections).toMatchObject([{ day: '2026-12-08', old: '14:00', now: '17:00', pay_cents: 9000, text: 'The owner corrected this after it was closed: finish 14:00 to 17:00. Why: Stayed back to cover the close. Goes into the next pay run.' }])
    expect(c.days[1].sheets[0].out).toBe('14:00'); expect(c.history).toEqual([])
    // A second correction starts from the first, not from the closed time.
    vi.setSystemTime(new Date('2026-12-22T02:00:00Z'))
    await fix({ out: '16:00', reason: 'It was 4 pm' })
    expect(fixes()[1]).toMatchObject({ old_cents: 24000, new_cents: 21000 })
  })

  it('is paid once, in the next run, in gross, tax, super, the pay line, the pay slip and year-to-date; then marked with the run', async () => {
    const first = await call(makeRun, 'POST', W1); await call(approveRun, 'POST', { run_id: first.json.run_id })
    await close(); await fix()
    const paidFirst = ytd(SAM), next = await call(makeRun, 'POST', W2)
    expect(next.status).toBe(201)
    const line = rowsOf('payroll_line_items').find(l => l.payroll_run_id === next.json.run_id && l.staff_member_id === SAM)!
    expect(line).toMatchObject({ gross_pay_cents: 15000 + 9000, hours_worked: 5, super_cents: Math.round(24000 * .12) })
    const parts = line.pay_lines as Array<{ type: string; cents: number; reason: string }>
    expect(parts.at(-1)).toMatchObject({ type: 'correction', cents: 9000, reason: 'Correction for Tue, 8 Dec (finish 14:00 to 17:00): Stayed back to cover the close' })
    expect(parts.reduce((t, p) => t + p.cents, 0)).toBe(24000)
    expect(fixes()[0].paid_in_run_id ?? null).toBeNull()                                   // a draft has paid nobody
    expect((await card()).corrections[0].text).toMatch(/On a pay run that is not approved yet\.$/)
    // Another run, whatever its dates, does not take it as well.
    expect((await buildPayrollRunChecked('b1', '2026-12-21', '2026-12-27')).lines).toEqual([])
    expect((await call(approveRun, 'POST', { run_id: next.json.run_id })).status).toBe(200)
    expect(fixes()[0].paid_in_run_id).toBe(next.json.run_id)
    expect(ytd(SAM)).toBe(paidFirst + 24000)
    expect((await card()).corrections[0].text).toMatch(/Paid in the pay run for Mon, 14 Dec to Sun, 20 Dec\.$/)
    expect((await buildPayrollRunChecked('b1', '2026-12-21', '2026-12-27')).lines).toEqual([])
    const slip = ((await call(runPayslips, 'GET', undefined, String(next.json.run_id))).json.payslips as Array<{ employee: string; gross_cents: number; ordinary: { cents: number }; penalties_cents: number; allowances: Array<{ label: string; cents: number }>; leave: Array<{ cents: number }> }>).find(s => s.employee === 'Sam Ortiz')!
    expect(slip.allowances[0].label).toMatch(/^Correction for Tue, 8 Dec/)
    expect(slip.ordinary.cents + slip.penalties_cents + slip.allowances.reduce((t, a) => t + a.cents, 0)).toBe(slip.gross_cents)
  })

  it('someone with no hours in the next period still gets it; a cancelled run lets go of it', async () => {
    await close(); await fix({ staff_member_id: KIT, timesheet_id: K1 })
    const next = await call(makeRun, 'POST', { period_start: '2026-12-21', period_end: '2026-12-27' })
    expect(rowsOf('payroll_line_items').map(l => [l.staff_member_id, l.hours_worked, l.gross_pay_cents])).toEqual([[KIT, 0, 9000]])
    expect((await call(makeRun, 'POST', { period_start: '2026-12-21', period_end: '2026-12-27' })).status).toBe(422)
    await call(cancelRun, 'POST', undefined, String(next.json.run_id))
    expect((await call(makeRun, 'POST', { period_start: '2026-12-21', period_end: '2026-12-27' })).status).toBe(201)
  })

  it('a run worked out before another took the correction is refused at saving, and nothing is written', async () => {
    const { savePayrollRunChecked } = await import('./payroll')
    await close(); await fix()
    const { lines } = await buildPayrollRunChecked('b1', '2026-12-21', '2026-12-27')
    await call(makeRun, 'POST', W2)      // takes it first; its dates do not touch the other's
    const had = runs().length
    expect(await savePayrollRunChecked('b1', 'u-owner', '2026-12-21', '2026-12-27', lines)).toMatchObject({ refused: 'This pay run was not saved: a correction on it is already on another pay run. Each is only paid once. Make the pay run again.' })
    expect(runs()).toHaveLength(had)
  })

  it('one taken by another run at the same moment refuses the approval and leaves no marks', async () => {
    await close(); await fix()
    const next = await call(makeRun, 'POST', W2); fixes()[0].paid_in_run_id = U(90)
    const r = await call(approveRun, 'POST', { run_id: next.json.run_id })
    expect(r).toMatchObject({ status: 409, json: { error: expect.stringMatching(/1 correction on it has already been paid in another pay run/) } })
    expect(one(S3).payroll_run_id).toBeNull(); expect(ytd(SAM)).toBe(0)
  })

  it('hours missed altogether can be added after closing; one that makes the pay less is kept and said, never taken off by itself', async () => {
    await close()
    await call(correct, 'POST', { staff_member_id: SAM, date: '2026-12-10', in: '09:00', out: '12:00', reason: 'Clock was down all day' })
    expect(fixes()[0]).toMatchObject({ timesheet_id: null, old_cents: 0, new_cents: 9000 })
    expect((await card()).corrections[0]).toMatchObject({ day: '2026-12-10', old: 'none', now: '12:00' })
    vi.setSystemTime(new Date('2026-12-22T02:00:00Z'))
    await fix({ out: '13:00', reason: 'Left at 1 pm' })
    const { lines } = await buildPayrollRunChecked('b1', W2.period_start, W2.period_end), sam = lines.find(l => l.staff_member_id === SAM)!
    expect(sam.gross_pay_cents).toBe(15000 + 9000)
    expect(sam.correction_items).toHaveLength(1)
    expect(sam.pay_notes).toEqual(['Correction for Tue, 8 Dec (finish 14:00 to 13:00): Left at 1 pm. This makes the pay $30.00 less. Aria has not taken it: agree it with them in writing first.'])
  })
})
