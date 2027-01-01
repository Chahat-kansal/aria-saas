import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 item 4 — timesheet rules: never rounded against the employee, breaks by the award's own table, the award's extras
 * in the pay (shortest shift, missed meal break) in the review AND the pay run, a tolerance the owner sets, edit history.
 *
 * MUTATION CHECK (RUN-TEAM-3.md): letting autoApprovable ignore the tolerance turned "inside the owner's tolerance" red.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))

import { reset, rowsOf, state } from './team3-fake-db'
import { computeHours } from './timesheets'
import { breakMinutes } from './time-clock'
import { autoApprovable, checkSheet, type PayContext, type SheetIn } from './timesheet-check'
import { pickAuto, runAutoApprove } from './timesheet-auto'
import { loadCheckedDays } from './timesheet-check-load'
import { applyPenaltyRates, type PayrollLineItem } from './payroll'
import { saveTeamRules } from './team-rules'
import { answerQuestion, askAbout } from './timesheet-query'
import { POST as reviewPost } from '@/app/api/staff/timesheets/review/route'
import { PATCH as sheetPatch } from '@/app/api/staff/timesheets/[id]/route'
import { GET as rulesGet, PUT as rulesPut } from '@/app/api/staff/timesheets/rules/route'
import { GET as reviewGet } from '@/app/api/staff/timesheets/review/route'

const MEL = 'Australia/Melbourne'
const ctx = (awards: PayContext['awards']): PayContext => ({ awards, state: 'VIC', timezone: MEL })
// Tuesday 15 Dec 2026, Melbourne is UTC+11: 9:00 am = 22:00 UTC the day before.
const at = (hhmm: string, day = 15) => new Date(Date.UTC(2026, 11, day, Number(hhmm.slice(0, 2)) - 11, Number(hhmm.slice(3, 5)))).toISOString()
const sheet = (over: Partial<SheetIn> = {}): SheetIn => ({ id: 't1', staff_member_id: 'sam', staff_name: 'Sam Ortiz', clock_in: at('09:00'), clock_out: at('15:00'), break_minutes: 30, break_type: 'unpaid', hours_worked: 5.5, pay_rate_cents: 3500, approved: false, ...over })
const planned = { start_time: '2026-12-15T09:00:00', end_time: '2026-12-15T15:00:00', break_minutes: 30, role: 'Barista' }
const NOW = '2026-12-16T02:00:00.000Z'
const kinds = (s: SheetIn, c = ctx(['retail']), emp = 'casual') => checkSheet(s, planned, true, emp, c, NOW).issues.map(i => i.kind)

describe('never rounded against the employee', () => {
  it('a part of one-hundredth of an hour rounds up; exact times are untouched', () => {
    expect(computeHours('2026-12-15T09:00:00Z', '2026-12-15T13:00:10Z', 0)).toBe(4.01)   // 10 seconds over: was 4.00
    expect(computeHours('2026-12-15T09:00:00Z', '2026-12-15T16:30:00Z', 0)).toBe(7.5)
    expect(computeHours('2026-12-15T09:00:00Z', '2026-12-15T16:30:00Z', 30)).toBe(7)
    expect(computeHours('2026-12-15T09:00:00Z', '2026-12-15T08:00:00Z', 0)).toBe(0)
  })
  it('an unpaid break is counted in whole minutes, rounded down', () => {
    expect(breakMinutes([{ type: 'break', start: '2026-12-15T12:00:00Z', end: '2026-12-15T12:29:40Z' }], '2026-12-15T15:00:00Z')).toBe(29)
    expect(breakMinutes([{ type: 'break', start: '2026-12-15T12:00:00Z', end: '2026-12-15T12:30:00Z' }], '2026-12-15T15:00:00Z')).toBe(30)
  })
})

describe('breaks by the award’s own table', () => {
  it('retail: a meal break past 5 hours, said with the minutes; a short one is called short', () => {
    const none = checkSheet(sheet({ clock_out: at('16:00'), break_minutes: 0, hours_worked: 7 }), null, false, 'casual', ctx(['retail']), NOW)
    expect(none.issues.map(i => i.text)).toEqual(['Worked 7h with no break recorded. The award asks for an unpaid meal break of at least 30 minutes on a shift that long.'])
    const short = checkSheet(sheet({ clock_out: at('16:00'), break_minutes: 15, hours_worked: 6.75 }), null, false, 'casual', ctx(['retail']), NOW)
    expect(short.issues.map(i => i.text)).toEqual(['Took a 15-minute break on a 7h shift. The award asks for at least 30 minutes.'])
    expect(kinds(sheet())).toEqual([])                                            // 6 hours with 30 minutes: fine
  })
  it('hospitality: no meal break on a 7-hour shift adds the award’s 50% and says so', () => {
    const base = checkSheet(sheet({ clock_out: at('16:00'), break_minutes: 30, hours_worked: 6.5 }), null, false, 'full_time', ctx(['hospitality']), NOW)
    const none = checkSheet(sheet({ clock_out: at('16:00'), break_minutes: 0, hours_worked: 7 }), null, false, 'full_time', ctx(['hospitality']), NOW)
    expect(base.issues).toEqual([])
    expect(none.pay_flags).toContain('missed_meal_extra')
    expect(none.pay_cents).toBe(7 * 3500 + 1750)                                  // 50% of $35.00 for the seventh hour
    expect(none.issues[0].text).toMatch(/adds 50% for each hour worked past the sixth/)
  })
  it('a shift under the award’s shortest is paid up to it', () => {
    const k = checkSheet(sheet({ clock_out: at('11:00'), break_minutes: 0, hours_worked: 2 }), null, false, 'casual', ctx(['retail']), NOW)
    expect(k.pay_cents).toBe(3 * 3500)
    expect(k.hours).toBe(2)                                                       // the hours worked are not rewritten
    expect(k.issues.map(i => i.text)).toEqual(['Shorter than the award’s minimum shift, so 1 more hour is paid.'])
    expect(checkSheet(sheet({ clock_out: at('11:00'), break_minutes: 0, hours_worked: 2 }), null, false, 'full_time', ctx(['retail']), NOW).pay_cents).toBe(2 * 3500)
  })
  it('the pay run pays the same extras the review shows', () => {
    const line: PayrollLineItem = { staff_member_id: 'sam', staff_name: 'Sam Ortiz', position: 'Barista', employment_type: 'casual', pay_frequency: 'weekly', hours_worked: 2, hourly_rate_cents: 3500, gross_pay_cents: 7000, tax_withheld_cents: 0, superannuation_rate: 12, super_cents: 840, net_pay_cents: 7000, allowances_cents: 0, timesheet_ids: ['t1'], ytd_gross_cents: 0, bank_bsb: null, bank_account: null, bank_account_name: null, tax_free_threshold: true }
    const ts = { clock_in: at('09:00'), clock_out: at('11:00'), staff_member_id: 'sam', total_pay_cents: 7000, pay_rate_cents: 3500, hours_worked: 2, break_minutes: 0, break_type: 'unpaid' }
    const [out] = applyPenaltyRates([line], [ts], { ctx: { award: 'retail', state: 'VIC', awards: ['retail'] }, timezone: MEL })
    expect(out.gross_pay_cents).toBe(3 * 3500)
    expect(out.super_cents).toBe(Math.round(3 * 3500 * 0.12))
    expect(out.pay_flags).toContain('min_engagement_topup')
    const hosp = applyPenaltyRates([{ ...line, employment_type: 'full_time', hours_worked: 7, gross_pay_cents: 24500 }], [{ ...ts, clock_out: at('16:00'), hours_worked: 7, total_pay_cents: 24500 }], { ctx: { award: 'retail', state: 'VIC', awards: ['hospitality'] }, timezone: MEL })
    expect(hosp[0].gross_pay_cents).toBe(24500 + 1750)
  })
})

describe('inside the owner’s tolerance', () => {
  const k = (s: Partial<SheetIn>, p: typeof planned | null = planned, emp = 'casual') => checkSheet(sheet(s), p, true, emp, ctx(['retail']), NOW)
  it('a timesheet within the tolerance of its published shift may approve itself', () => {
    const near = k({ clock_in: at('09:04'), clock_out: at('15:07'), hours_worked: 5.55 })
    expect(autoApprovable(near, 10)).toBe(true)
    expect(autoApprovable(near, 5)).toBe(false)                                   // 7 minutes over at the finish
    const late = k({ clock_in: at('09:08'), hours_worked: 5.37 })
    expect(late.issues.map(i => i.kind)).toEqual(['late'])                        // the owner still sees "late" if they look
    expect(autoApprovable(late, 10)).toBe(true)
  })
  it('everything else waits for a person', () => {
    expect(autoApprovable(k({}, null), 30)).toBe(false)                           // not on a published shift
    expect(autoApprovable(k({ clock_out: at('16:00'), break_minutes: 0, hours_worked: 7 }), 30)).toBe(false)   // no break, and over tolerance
    expect(autoApprovable(k({ break_minutes: 0, hours_worked: 6 }), 30)).toBe(false)                           // missed break
    expect(autoApprovable(k({ pay_rate_cents: null }), 30)).toBe(false)           // no rate: pay unknown
    expect(autoApprovable(k({ finish_entered_later: true }), 30)).toBe(false)
    expect(autoApprovable(k({ clock_out: null, hours_worked: null }), 30)).toBe(false)
    expect(autoApprovable({ ...k({}), approved: true }, 30)).toBe(false)
  })
  it('not until an hour after the finish, and never into overtime', () => {
    const a = k({}), week = [1, 2, 3, 4, 5].map(i => ({ ...a, id: 'w' + i, hours: 8 }))
    expect(pickAuto([a], { t1: at('15:00') }, 10, new Date(Date.parse(at('15:00')) + 20 * 60_000).toISOString())).toEqual([])
    expect(pickAuto([a], { t1: at('15:00') }, 10, NOW)).toEqual(['t1'])
    expect(pickAuto(week, Object.fromEntries(week.map(w => [w.id, at('15:00')])), 10, NOW)).toEqual([])   // 40 hours that week
  })
})

describe('the whole path, against the fake database', () => {
  const T1 = '00000000-0000-4000-8000-0000000000c1', T2 = '00000000-0000-4000-8000-0000000000c2'
  beforeEach(() => reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, industry: 'liquor store', business_state: 'VIC' }],
    staff_members: [{ id: 'sam', business_id: 'b1', user_id: 'u-sam', first_name: 'Sam', last_name: 'Ortiz', status: 'active', portal_enabled: true, employment_type: 'casual', pay_rate_cents: 3500, custom_fields: {}, updated_at: '2026-12-01T00:00:00Z' }],
    pos_rosters: [{ id: 'r1', business_id: 'b1', outlet_id: 'o1', week_start: '2026-12-14', published: true, status: 'published', shifts: [
      { id: 's1', staff_member_id: 'sam', staff_name: 'Sam Ortiz', start_time: '2026-12-15T09:00:00', end_time: '2026-12-15T15:00:00', break_minutes: 30, hours: 5.5 },
      { id: 's2', staff_member_id: 'sam', staff_name: 'Sam Ortiz', start_time: '2026-12-16T09:00:00', end_time: '2026-12-16T15:00:00', break_minutes: 30, hours: 5.5 },
    ] }],
    pos_timesheets: [
      { id: T1, business_id: 'b1', staff_member_id: 'sam', staff_name: 'Sam Ortiz', clock_in: at('09:04'), clock_out: at('15:07'), break_minutes: 30, break_type: 'unpaid', hours_worked: 5.55, pay_rate_cents: 3500, approved: false, status: 'pending', allowances: [{ type: 'source', value: 'phone' }] },
      { id: T2, business_id: 'b1', staff_member_id: 'sam', staff_name: 'Sam Ortiz', clock_in: at('09:40', 16), clock_out: at('15:00', 16), break_minutes: 30, break_type: 'unpaid', hours_worked: 4.84, pay_rate_cents: 3500, approved: false, status: 'pending', allowances: [] },
    ],
  }))
  const RUN_AT = new Date('2026-12-16T13:00:00Z')   // midnight in Melbourne, Thursday 17 Dec

  it('off until the owner switches it on', async () => {
    expect(await runAutoApprove('b1', RUN_AT)).toMatchObject({ on: false, approved: 0 })
    expect(rowsOf('pos_timesheets').every(t => t.approved === false)).toBe(true)
    state.user = { id: 'u-owner' }
    const got = await (rulesGet as () => Promise<Response>)()
    expect(await got.json()).toMatchObject({ auto_approve: false, tolerance_min: 0, can_change: true })
  })
  it('on: the one inside the tolerance is approved by the rule, the late one is left, and a second run changes nothing', async () => {
    state.user = { id: 'u-owner' }
    const put = await (rulesPut as (r: Request) => Promise<Response>)(new Request('http://t/x', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auto_approve: true, tolerance_min: 10 }) }))
    expect(put.status).toBe(200)
    const run = await runAutoApprove('b1', RUN_AT)
    expect(run).toMatchObject({ on: true, approved: 1, left: 1, ids: [T1] })
    const done = rowsOf('pos_timesheets').find(t => t.id === T1)!
    expect(done).toMatchObject({ approved: true, status: 'approved', hours_worked: 5.55 })   // the hours clocked, not the 5.5 rostered
    expect(done.approved_by).toBeUndefined()                                      // no person's name on a rule's decision
    expect(done.allowances).toEqual([{ type: 'source', value: 'phone' }, { type: 'auto_approved', at: RUN_AT.toISOString(), tolerance_min: 10 }])
    expect(rowsOf('pos_timesheets').find(t => t.id === T2)!.approved).toBe(false) // 40 minutes late
    expect((await runAutoApprove('b1', RUN_AT)).approved).toBe(0)
    const seen = await loadCheckedDays('b1', '2026-12-14', '2026-12-20', { now: RUN_AT })
    expect(seen.sheets.find(s => s.id === T1)!.history).toEqual(['Approved by your rule on 17/12/2026: inside 10 minutes of the roster.'])
  })
  it('MS-OFF-SWITCH: switched on and then off through the route, nothing approves itself', async () => {
    state.user = { id: 'u-owner' }; const put = (auto_approve: boolean) => (rulesPut as (r: Request) => Promise<Response>)(new Request('http://t/x', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auto_approve, tolerance_min: 10 }) }))
    expect((await put(true)).status).toBe(200); expect((await put(false)).status).toBe(200); const was = JSON.stringify(rowsOf('pos_timesheets')); expect(await runAutoApprove('b1', RUN_AT)).toMatchObject({ on: false, approved: 0 }); expect(JSON.stringify(rowsOf('pos_timesheets'))).toBe(was)
  })
  it('a question about the hours holds the timesheet from both approvals, before and after it is answered', async () => {
    rowsOf('pos_timesheets').forEach(t => { t.updated_at = '2026-12-16T00:00:00Z' })
    await saveTeamRules('b1', { timesheet_auto_approve: true, timesheet_tolerance_min: 10 })
    expect(await askAbout('b1', T1, 'Did you stay back on Tuesday?', 'u-owner', RUN_AT)).toBeNull()
    const bulk = async () => (await (reviewPost as (r: Request) => Promise<Response>)(new Request('http://t/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ week_start: '2026-12-14', ids: [T1] }) }))).json()
    state.user = { id: 'u-owner' }
    expect((await runAutoApprove('b1', RUN_AT)).approved).toBe(0)
    expect(await bulk()).toMatchObject({ approved: 0, held: 1 })
    expect(await answerQuestion('b1', 'sam', T1, 'Yes, the delivery was late', RUN_AT)).toBeNull()
    expect((await runAutoApprove('b1', RUN_AT)).approved).toBe(0)
    expect(await bulk()).toMatchObject({ approved: 0, held: 1 })
    expect(rowsOf('pos_timesheets').find(t => t.id === T1)!.approved).toBe(false)
  })
  it('a question asked while the job is running still holds it, and is not wiped', async () => {
    rowsOf('pos_timesheets').forEach(t => { t.updated_at = '2026-12-16T00:00:00Z' })
    await saveTeamRules('b1', { timesheet_auto_approve: true, timesheet_tolerance_min: 10 })
    const row = rowsOf('pos_timesheets').find(t => t.id === T1)!
    // The question lands at the moment of the job's own write.
    state.fail = (t, op) => { if (t === 'pos_timesheets' && op === 'update' && row.updated_at === '2026-12-16T00:00:00Z') { row.allowances = [{ type: 'query', text: 'Late?', at: '2026-12-16T12:59:00Z' }]; row.updated_at = '2026-12-16T12:59:00Z' } return null }
    expect((await runAutoApprove('b1', RUN_AT)).approved).toBe(0)
    expect(row).toMatchObject({ approved: false, allowances: [{ type: 'query', text: 'Late?' }] })
  })
  it('a staff login cannot change the rule', async () => {
    state.user = { id: 'u-sam' }
    const put = await (rulesPut as (r: Request) => Promise<Response>)(new Request('http://t/x', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auto_approve: true, tolerance_min: 30 }) }))
    expect(put.status).toBe(403)
    expect(rowsOf('agent_settings')).toHaveLength(0)
  })
  it('an edit keeps what the clock said, who changed it and when', async () => {
    state.user = { id: 'u-owner' }
    const res = await (sheetPatch as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t/x', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clock_out: '2026-12-16T15:30:00', break_minutes: 20 }) }), { params: { id: T2 } })
    expect(res.status).toBe(200)
    const row = rowsOf('pos_timesheets').find(t => t.id === T2)!
    const edit = (row.allowances as Array<Record<string, unknown>>).find(e => e.type === 'edit')!
    expect(edit).toMatchObject({ by: 'u-owner', was: { clock_out: at('15:00', 16), break_minutes: 30 }, now: { clock_out: at('15:30', 16), break_minutes: 20 } })
    expect(row.hours_worked).toBe(5.5)                                            // 9:40 to 3:30 less 20 minutes
    const seen = await loadCheckedDays('b1', '2026-12-14', '2026-12-20', { now: RUN_AT })
    expect(seen.sheets.find(s => s.id === T2)!.history?.[0]).toMatch(/^The owner changed finish 15:00 to 15:30, break 30 to 20 min on \d{2}\/\d{2}\/\d{4}\.$/)
    // Approving without changing a time adds no history line.
    await (sheetPatch as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t/x', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ approved: true }) }), { params: { id: T2 } })
    expect((rowsOf('pos_timesheets').find(t => t.id === T2)!.allowances as unknown[]).length).toBe(1)
  })
  it('overtime is said before it happens, from hours clocked and shifts still to come', async () => {
    // 22 hours already approved earlier in the week (32.39 with the two above), and a published 9-hour shift on Friday.
    rowsOf('pos_timesheets').push({ id: 'big', business_id: 'b1', staff_member_id: 'sam', staff_name: 'Sam Ortiz', clock_in: at('06:00', 14), clock_out: at('20:00', 14), break_minutes: 0, break_type: 'unpaid', hours_worked: 22, pay_rate_cents: 3500, approved: true, status: 'approved', allowances: [] })
    ;(rowsOf('pos_rosters')[0].shifts as unknown[]).push({ id: 's5', staff_member_id: 'sam', staff_name: 'Sam Ortiz', start_time: '2026-12-18T08:00:00', end_time: '2026-12-18T17:30:00', break_minutes: 30, hours: 9 })
    vi.useFakeTimers(); vi.setSystemTime(RUN_AT)
    state.user = { id: 'u-owner' }
    const res = await (reviewGet as (r: Request) => Promise<Response>)(new Request('http://t/x?week_start=2026-12-14'))
    vi.useRealTimers()
    const j = await res.json() as { ahead: Array<{ text: string }>; rules: { auto_approve: boolean } }
    expect(j.ahead.map(a => a.text)).toEqual(['Sam Ortiz passes 38 hours on Fri 18 Dec: 32.39 hours so far and 9 hours rostered. 3.39 hours of it would be overtime.'])
    expect(j.rules.auto_approve).toBe(false)
  })
})

describe('the rule is saved with the other team rules', () => {
  beforeEach(() => reset())
  it('a tolerance is 1 to 30 minutes', async () => {
    expect((await saveTeamRules('b1', { timesheet_auto_approve: true, timesheet_tolerance_min: 99 })).timesheet_tolerance_min).toBe(30)
    expect((await saveTeamRules('b1', { timesheet_tolerance_min: -5 })).timesheet_tolerance_min).toBe(0)
  })
})
