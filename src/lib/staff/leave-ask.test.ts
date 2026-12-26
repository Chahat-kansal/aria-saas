import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-8 (bars 13 and 14) — one count of leave for a request from a phone, time off from the roster, the timecard and the pay run; and asking,
 * taking back, and cancelling. The rules are quoted on leave-count.ts. Through the real routes against the database that refuses what the live one does.
 *
 * MUTATION CHECKS (each run, each went red; list in reports/team8/leave.md): C1 public holiday uses leave · C2 unknown holiday taken out quietly ·
 * C3 calendar days · C4 no 38-hour cap · C5 pattern skipped · C6 usual week skipped · C7 part day ignores the shift · C8 even spread for new leave ·
 * C9 old leave respread · A1 overlap allowed · A2 a second tap kept · A3 waiting leave not counted · A4 nothing builds up before the date ·
 * A5 someone else's request cancelled · A6 approved leave cancelled by its own person · A7 cancel leaves them off the roster · A8 a paid leave cancelled ·
 * A9 the manager's reason lost · A10 a manager cancels what nobody asked · A11 a failed read shown as no leave ·
 * R1 the break always in proportion · R2 the break of a pattern shift not looked up · R3 agreed hours the limit under every award · R4 no award asked · R5 a colleague's
 * leave told apart from none · R6 the timecard shows the clock hours of a part day.
 */
const sms = vi.hoisted(() => vi.fn(async () => null))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
vi.mock('./notices-store', () => ({ noticeNow: async () => undefined, syncNotices: async () => ({}) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: sms }))

import { countLeave, daysOn, usualWeek, type LeaveFacts, type WorkSpan } from './leave-count'
import { keptOn, readLeaveNotes, typedNote, withCancelAsk, withCancelRefused, withReason } from './leave-notes'
import { partOf } from './time-off'
import { isAuPublicHoliday } from '@/lib/au-public-holidays'
import { loadLeaveCounter } from './leave-count-load'
import { reset, rowsOf, state } from './team3-fake-db'
import { loadLeaveBalances } from './leave-balance'
import { loadTimecard } from './timesheet-card-load'
import { buildPayrollRunChecked } from './payroll'
import { GET as list, PATCH as takeBack, POST as ask } from '@/app/api/staff/portal/leave/route'
import { GET as preview } from '@/app/api/staff/portal/leave/preview/route'
import { PATCH as answer } from '@/app/api/staff/leave/[id]/route'
import { POST as timeOff } from '@/app/api/staff/roster/time-off/route'
import { GET as inbox } from '@/app/api/staff/requests/route'
import { POST as makeRun } from '@/app/api/staff/payroll/route'

type J = Record<string, any>
const FT = { employment_type: 'full_time', week_hours: null, day_hours: null }, PT = { employment_type: 'part_time', week_hours: 20, day_hours: 5 }
const day = (n: number) => `2027-02-${String(n).padStart(2, '0')}`   // 1 February 2027 is a Monday
const s = (d: string, a = '09:00', z = '17:06', br = 30): WorkSpan => ({ start_time: `${d}T${a}:00`, end_time: `${d}T${z}:00`, break_minutes: br })
const facts = (x: Partial<LeaveFacts> = {}): LeaveFacts => ({ person: FT, roster: [], pattern: null, usual: null, holiday: () => false, ...x })
const week5 = [1, 2, 3, 4, 5].map(n => s(day(n)))

describe('what leave uses', () => {
  it('Monday to Sunday for a Monday to Friday person is five days, not seven', () => {
    const c = countLeave(facts({ roster: week5 }), day(1), day(7))
    expect(c).toMatchObject({ hours: 38, days: 5, bases: ['roster'] }); expect(c.by_day.map(x => x.day)).toEqual([1, 2, 3, 4, 5].map(day)); expect(c.words[0]).toBe('Worked out from the published roster.')
  })
  it('a public holiday inside it uses none (s 89), and is named; one on a day off changes nothing', () => {
    const c = countLeave(facts({ roster: week5, holiday: d => d === day(3) }), day(1), day(7))
    expect(c).toMatchObject({ hours: 30.4, days: 4, holidays: [day(3)] }); expect(c.words.join(' ')).toContain('Wed 3 Feb is a public holiday, so it does not use leave.')
    expect(countLeave(facts({ roster: week5, holiday: d => d === day(6) }), day(1), day(7))).toMatchObject({ days: 5, holidays: [] })
  })
  it('a date the holiday table does not reach is counted and said, never taken out quietly', () => {
    const c = countLeave(facts({ roster: week5, holiday: () => null }), day(1), day(2)); expect(c.days).toBe(2); expect(c.holiday_unknown).toEqual([day(1), day(2)]); expect(c.words.join(' ')).toMatch(/does not know the public holidays that far ahead/)
  })
  it('no roster yet: the pattern, then the usual week, then agreed hours over Monday to Friday, and says which', () => {
    const pattern = (m: string) => [s(m, '09:00', '14:00', 0)], usual = usualWeek([s('2027-01-19', '09:00', '15:00', 0), s('2027-01-26', '09:00', '15:00', 0)])
    expect(countLeave(facts({ person: PT, pattern, usual }), day(1), day(7))).toMatchObject({ hours: 5, days: 1, bases: ['pattern'] })
    expect(countLeave(facts({ person: PT, usual }), day(1), day(7))).toMatchObject({ hours: 6, days: 1.2, bases: ['usual'], by_day: [{ day: day(2) }] })
    const agreed = countLeave(facts({ person: PT }), day(1), day(7)); expect(agreed).toMatchObject({ hours: 20, days: 4, bases: ['agreed'] }); expect(agreed.words[0]).toContain('spreads the agreed weekly hours')
    expect(countLeave(facts(), day(6), day(7))).toMatchObject({ days: 0, by_day: [] })
  })
  it('a published week they are not on at all falls back too; a week they are on is the roster only', () => {
    expect(countLeave(facts({ roster: [s(day(1))] }), day(1), day(14)).bases).toEqual(['roster', 'agreed'])
    expect(countLeave(facts({ roster: [s(day(1))] }), day(1), day(7)).days).toBe(1)
  })
  it('nothing to go on is unknown hours, never a made-up number', () => { const c = countLeave(facts({ person: { employment_type: 'casual', week_hours: null, day_hours: null } }), day(1), day(7)); expect(c.hours).toBeNull(); expect(c.days).toBe(5); expect(c.words[0]).toContain('hours are not known') })
  it('hours past an ordinary week use no leave', () => { const c = countLeave(facts({ roster: [...week5, s(day(6))] }), day(1), day(7)); expect(c).toMatchObject({ hours: 38, days: 5, capped: true }) })
  it('part of a day is the working time inside it, the break in proportion', () => {
    const c = countLeave(facts({ roster: [s(day(1), '09:00', '17:00', 60)] }), day(1), day(1), { from: '13:00', to: '19:00' }); expect(c.hours).toBe(3.5)   // 4 of 8 hours there, 7 of them paid
    expect(countLeave(facts(), day(1), day(1), { from: '09:00', to: '11:00' }).hours).toBe(2)
  })
  it('one week seen is not a usual week, and a one-off Saturday is not usual', () => {
    expect(usualWeek([s(day(1))])).toBeNull()
    const u = usualWeek(['2027-01-04', '2027-01-11', '2027-01-18'].map(d => s(d)).concat(s('2027-01-09')))!; expect(u.map(x => !!x)).toEqual([true, false, false, false, false, false, false])
  })
  it('leave over two pays goes on the days it was counted from; older leave keeps its even spread', () => {
    const c = countLeave(facts({ roster: [...week5, ...[8, 9].map(n => s(day(n)))] }), day(5), day(8)), l = { start_date: day(5), end_date: day(8), days_taken: 2, created_at: '2027-01-20T00:00:00Z' }
    expect(daysOn(l, [day(5), day(6), day(7)], c)).toBeCloseTo(1, 6); expect(daysOn(l, [day(8)], c)).toBeCloseTo(1, 6); expect(daysOn(l, [day(6)], c)).toBe(0)
    expect(daysOn({ ...l, created_at: '2026-12-25T23:00:00Z' }, [day(5), day(6), day(7)], c)).toBe(1.5); expect(daysOn({ ...l, created_at: null }, [day(8)], c)).toBe(.5)
    expect(daysOn({ ...l, days_taken: 4 }, [day(8)], c)).toBe(1)   // a number somebody typed is spread evenly
  })
})

/** The joined run's three cases, on the figures of its pretend shop (reports/team8/leave.md has the sums by hand). */
describe('the joined run: breaks, holidays and agreed hours', () => {
  const d = (x: string, a = '08:00', z = '16:06', b: string | null = '11:45'): WorkSpan => ({ ...s(x, a, z), break_at: b }), four = ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'], plus = (x: string, n: number) => new Date(Date.parse(x) + n * 86400000).toISOString().slice(0, 10)
  const tamsin = usualWeek(four.flatMap(m => [0, 1, 2, 3, 4].map(n => d(plus(m, n))))), bo = usualWeek(four.flatMap(m => [0, 2, 4, 6].map(n => d(plus(m, n), '10:00', '16:00', '12:45')))), pt = { employment_type: 'part_time', week_hours: 16.5, day_hours: 5.5 }
  it('part of a day: only the break inside the part asked for comes off', () => {
    const h = (from: string, to: string, x: Partial<LeaveFacts> = { usual: tamsin }) => countLeave(facts(x), day(1), day(1), { from, to }).hours
    expect(h('08:00', '11:00')).toBe(3); expect(h('08:00', '12:00')).toBe(3.75); expect(h('08:00', '13:00')).toBe(4.5); expect(h('12:15', '16:06')).toBe(3.85); expect(h('08:00', '16:06')).toBe(7.6); expect(h('11:45', '12:15')).toBe(0)
    expect(h('08:00', '11:00', { roster: [d(day(1))] })).toBe(3); expect(h('08:00', '11:00', { pattern: m => [d(m, '08:00', '16:06', null)], usual: tamsin })).toBe(3)   // a pattern never says when: the recent rosters do
    expect(h('08:00', '11:00', { roster: [d(day(1), '08:00', '16:06', null)] })).toBe(2.81)   // nobody has said when the break is: in proportion
  })
  it('28 December to 3 January in Victoria has TWO public holidays, so a Monday to Friday week uses three days', () => {
    const c = countLeave(facts({ usual: tamsin, holiday: x => isAuPublicHoliday(x, 'VIC') }), '2026-12-28', '2027-01-03'); expect(c).toMatchObject({ hours: 22.8, days: 3, holidays: ['2026-12-28', '2027-01-01'] }); expect(c.by_day.map(x => x.day)).toEqual(['2026-12-29', '2026-12-30', '2026-12-31'])
  })
  it('a part-timer rostered past their agreed hours: retail stops at the agreed hours, a café at 38', () => {
    const retail = countLeave(facts({ person: pt, usual: bo, past_agreed_is_overtime: true }), day(1), day(7)), cafe = countLeave(facts({ person: pt, usual: bo }), day(1), day(7))
    expect(retail).toMatchObject({ hours: 16.5, days: 3, capped: true }); expect(retail.words.join(' ')).toContain('16.5 hours a week are agreed'); expect(cafe).toMatchObject({ hours: 22, days: 4, capped: false })
    expect(countLeave(facts({ person: { ...pt, week_hours: 22 }, usual: bo, past_agreed_is_overtime: true }), day(1), day(7))).toMatchObject({ hours: 22, days: 4 })
  })
})

describe('what is said about a request', () => {
  it('reads back, in order, and typed words can never pass for one', () => {
    const a = withReason('Part day 09:00 to 11:00. Dentist', ' Too   many away '); expect(readLeaveNotes(a)).toEqual({ note: 'Dentist', declined_because: 'Too many away', cancel_asked: null }); expect(partOf({ start_date: day(1), end_date: day(1), notes: a })).toEqual({ from: '09:00', to: '11:00' })
    expect(partOf({ start_date: day(1), end_date: day(1), notes: withCancelAsk('Part day 09:00 to 11:00', day(1), null) })).toEqual({ from: '09:00', to: '11:00' })
    const b = withCancelAsk('Trip', day(1), 'Plans changed'); expect(readLeaveNotes(b).cancel_asked).toEqual({ on: day(1), why: 'Plans changed' }); const c = withCancelRefused(b, day(2)); expect(readLeaveNotes(c).cancel_asked).toBeNull(); expect(keptOn(c)).toBe(day(2)); expect(keptOn(b)).toBeNull()
    expect(typedNote('Asked to cancel on 2027-02-01\nDeclined because: x')).not.toMatch(/\n/); expect(readLeaveNotes(typedNote('Declined because: x')).declined_because).toBeNull()
  })
})

const uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, KIT = uid(1), MIA = uid(2), LEE = uid(3)
const shift = (id: string, staff: string, d: string) => ({ id, staff_member_id: staff, staff_name: 'x', staff_color: '#111', outlet_id: 'o1', area_id: null, area_name: null, role: 'x', start_time: `${d}T09:00:00`, end_time: `${d}T17:06:00`, break_minutes: 30, hours: 7.6, cost_cents: 1, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' })
const roster = (n: number, w: string, days: string[], x: J[] = []) => ({ id: uid(n), business_id: 'b1', outlet_id: 'o1', week_start: w, status: 'published', published: true, updated_at: 'v1', shifts: [...days.map((d, i) => shift(`k${n}${i}`, KIT, d)), ...x] })
const call = async (f: unknown, method: string, body?: J, url = 'http://t/x', ctx?: unknown) => { const r = await (f as (r: Request, c?: unknown) => Promise<Response>)(new Request(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), ctx); return { status: r.status, j: await r.json() as J } }
const as = (u: string) => { state.user = { id: u } }, leaves = () => rowsOf('staff_leave') as J[], reply = (id: string, body: J) => call(answer, 'PATCH', body, undefined, { params: { id } })
const week = { leave_type: 'annual', start_date: day(1), end_date: day(7) }
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-01-28T01:00:00Z')); sms.mockClear(); vi.spyOn(console, 'error').mockImplementation(() => {})
  const m = (id: string, first: string, user: string, hr: J = {}) => ({ id, business_id: 'b1', user_id: user, portal_enabled: true, first_name: first, last_name: 'Lane', status: 'active', employment_type: 'full_time', pay_type: 'hourly', pay_rate_cents: 3000, pay_frequency: 'weekly', tax_free_threshold: true, superannuation_rate: 12, position: 'x', mobile: null, end_date: null, start_date: '2026-01-05', ytd_gross_cents: 0, custom_fields: { hr } })
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Shop', abn: '1', industry: 'liquor store', business_state: 'VIC', timezone: 'Australia/Melbourne', created_at: '2026-01-01T00:00:00Z' }], pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Main', is_default: true, is_active: true }],
    staff_members: [m(KIT, 'Kit', 'u-kit'), m(MIA, 'Mia', 'u-mia'), m(LEE, 'Lee', 'u-lee', { permissions: ['approve_leave', 'edit_roster'] })],
    pos_rosters: [roster(11, day(1), [1, 2, 3, 4, 5].map(day)), roster(12, day(8), [8, 9, 10, 11, 12].map(day))],
    staff_leave_balances: [{ id: uid(40), business_id: 'b1', staff_member_id: KIT, leave_type: 'annual', year: 2027, opening_balance_days: 10, accrued_days: 0, adjusted_days: 0, taken_days: 0, created_at: '2027-01-28T00:00:00Z', updated_at: null }],
    staff_leave: [], staff_availability: [], staff_shifts: [], pos_timesheets: [], payroll_runs: [], payroll_line_items: [], shift_swaps: [], audit_logs: [], agent_settings: [], staff_documents: [], pay_corrections: [], pay_periods: [], timesheet_edits: [],
  })
  as('u-kit')
})

describe('asking', () => {
  const see = (q: J) => call(preview, 'GET', undefined, 'http://t/x?' + new URLSearchParams(q as Record<string, string>))
  it('shows hours, the balance today and on the day, and the shifts, and writes nothing', async () => {
    const r = await see({ type: 'annual', from: day(1), to: day(7) }), today = (await loadLeaveBalances('b1', KIT))[0].remaining_days
    expect(r.status).toBe(200); expect(r.j).toMatchObject({ hours: 38, days: 5, enough: true, balance: { today, waiting: 0, builds_up: true } }); expect(r.j.shifts).toHaveLength(5); expect(leaves()).toEqual([])
    expect(r.j.balance.then).toBeGreaterThan(today); expect(r.j.balance.after).toBeCloseTo(r.j.balance.then - 5, 2)
  })
  it('the request, time off from the roster, the timecard and the pay run all come to the same', async () => {
    const r = await call(ask, 'POST', week); expect(r).toMatchObject({ status: 201, j: { hours: 38, leave: { days_taken: 5, status: 'pending' } } })
    as('u-owner'); const mia = await call(timeOff, 'POST', { staff_id: MIA, from: day(1), to: day(7), leave_type: 'annual', part: null, note: null, days: null }); expect(mia).toMatchObject({ status: 201, j: { days: 5 } })   // agreed hours: she is not on the roster
    expect((await reply(leaves()[0].id, { status: 'approved' })).status).toBe(200); vi.setSystemTime(new Date('2027-02-15T01:00:00Z'))
    const card = (await loadTimecard('b1', KIT, day(1)))!; expect(card.days.map(d => d.lines.filter(l => l.type === 'leave').reduce((t, l) => t + (l.hours ?? 0), 0))).toEqual([7.6, 7.6, 7.6, 7.6, 7.6, 0, 0])
    const { lines } = await buildPayrollRunChecked('b1', day(1), day(7)); for (const id of [KIT, MIA]) expect(lines.find(l => l.staff_member_id === id)!.leave_items).toMatchObject([{ hours: 38, cents: 114000 }])
  })
  it('which award covers the shop decides where a part-timer’s ordinary week ends', async () => {
    const at = async (industry: string) => { rowsOf('businesses')[0].industry = industry; return (await loadLeaveCounter('b1', [KIT], day(1), day(7))).facts(KIT)!.past_agreed_is_overtime }
    expect(await at('grocery')).toBe(true); expect(await at('cafe')).toBe(false); expect(await at('')).toBe(false)
  })
  it('part of a day is one figure on the request, the timecard and the pay run, with a break inside it', async () => {
    for (const r of rowsOf('pos_rosters') as J[]) for (const x of r.shifts) x.break_at = '12:00'
    const r = await call(ask, 'POST', { leave_type: 'annual', start_date: day(2), end_date: day(2), part_from: '09:00', part_to: '13:00' }); expect(r.j.hours).toBe(3.5); as('u-owner'); await reply(leaves()[0].id, { status: 'approved' })
    const line = (await loadTimecard('b1', KIT, day(1)))!.days[1].lines.find(l => l.type === 'leave')!; expect(line).toMatchObject({ hours: 3.5, pay_cents: 10500 }); expect((await buildPayrollRunChecked('b1', day(1), day(7))).lines.find(l => l.staff_member_id === KIT)!.leave_items).toMatchObject([{ hours: 3.5, cents: 10500 }])
  })
  it('leave over a weekend and two pays is paid on its working days, once', async () => {
    await call(ask, 'POST', { ...week, start_date: day(5), end_date: day(8) }); as('u-owner'); await reply(leaves()[0].id, { status: 'approved' })
    const paid = async (a: string, z: string) => (await buildPayrollRunChecked('b1', a, z)).lines.find(l => l.staff_member_id === KIT)?.leave_items?.[0].hours
    expect(await paid(day(1), day(7))).toBe(7.6); expect(await paid(day(8), day(14))).toBe(7.6)
  })
  it('a public holiday is not taken from them: Labour Day in Victoria, 8 March 2027', async () => {
    const r = await see({ type: 'annual', from: '2027-03-08', to: '2027-03-12' }); expect(r.j).toMatchObject({ days: 4, holidays: ['2027-03-08'], bases: ['agreed'] })
  })
  it('refuses an overlap in words, whole days or part, and a second tap leaves one request', async () => {
    await call(ask, 'POST', week); const r = await call(ask, 'POST', { ...week, start_date: day(5), end_date: day(9) }); expect(r.status).toBe(409); expect(r.j.error).toBe('You have already asked for leave then: Mon 1 Feb to Sun 7 Feb. Cancel that one first, or pick other days.')
    expect((await see({ type: 'sick', from: day(3), to: day(3) })).status).toBe(409)
    as('u-mia'); expect((await call(ask, 'POST', week)).status).toBe(201)   // somebody else's leave is not hers
    reset({ ...state.t, staff_leave: [] }); as('u-kit'); const two = await Promise.all([call(ask, 'POST', week), call(ask, 'POST', week)]); expect(two.map(x => x.status).sort()).toEqual([201, 409]); expect(leaves().filter(l => l.status === 'pending')).toHaveLength(1)
  })
  it('counts what is waiting, and refuses more than there would be', async () => {
    await call(ask, 'POST', week); const r = await see({ type: 'annual', from: day(8), to: day(12) }); expect(r.j.balance.waiting).toBe(5); expect(r.j.balance.then).toBeLessThan(r.j.balance.today - 4)
    Object.assign(rowsOf('staff_leave_balances')[0], { opening_balance_days: 6 }); const n = await call(ask, 'POST', { ...week, start_date: day(8), end_date: day(12) }); expect(n.status).toBe(400); expect(n.j.error).toMatch(/^That uses 5 days and you would have 1\.\d+ days of annual leave by then/); expect(leaves()).toHaveLength(1)
  })
  it('checks what is sent: kind, dates, days gone, no work, part of a day', async () => {
    for (const [x, why] of [[{ leave_type: 'party' }, /kind of leave/], [{ start_date: '2027-02-30' }, /first and the last/], [{ end_date: '2027-01-30' }, /on or after/], [{ start_date: '2027-01-20', end_date: '2027-01-21' }, /already gone/], [{ start_date: day(6), end_date: day(7) }, /not down to work/], [{ part_from: '09:00', part_to: '11:00' }, /needs one day/]] as const) { const r = await call(ask, 'POST', { ...week, ...x }); expect(r.status).toBe(400); expect(r.j.error).toMatch(why) }
    expect(leaves()).toEqual([]); expect((await call(ask, 'POST', { leave_type: 'sick', start_date: '2027-01-27', end_date: '2027-01-27' })).status).toBe(201)
    const p = await call(ask, 'POST', { leave_type: 'annual', start_date: day(2), end_date: day(2), part_from: '09:00', part_to: '13:03', notes: 'Dentist' }); expect(p).toMatchObject({ status: 201, j: { hours: 3.8, leave: { days_taken: .5 } } }); expect(leaves()[1].notes).toBe('Part day 09:00 to 13:03. Dentist')
  })
})

describe('following, taking back and cancelling', () => {
  const mine = async () => (await call(list, 'GET')).j.leave as J[], cancel = (id: string, why?: string) => call(takeBack, 'PATCH', { id, why })
  it('a waiting request is taken back; only by its own person', async () => {
    await call(ask, 'POST', week); const id = leaves()[0].id; expect((await mine())[0]).toMatchObject({ status: 'pending', can_cancel: 'now' })
    as('u-mia'); const hers = await cancel(id), nobody = await cancel(uid(99)); expect(hers.status).toBe(404); expect(hers).toEqual(nobody); expect(leaves()[0].status).toBe('pending')   // the same words as one that was never there
    as('u-kit'); expect((await cancel(id)).j).toMatchObject({ cancelled: true }); expect(leaves()[0].status).toBe('cancelled'); expect((await cancel(id)).status).toBe(409)
    as('u-owner'); expect((await reply(id, { status: 'approved' })).status).toBe(409); expect(leaves()[0].status).toBe('cancelled')
  })
  it('approved leave is asked about, and a yes gives back the shifts and the balance', async () => {
    const before = (await loadLeaveBalances('b1', KIT))[0].remaining_days; await call(ask, 'POST', week); const id = leaves()[0].id
    as('u-owner'); await reply(id, { status: 'approved' }); const absent = () => (rowsOf('pos_rosters')[0].shifts as J[]).filter(x => x.absent).length; expect(absent()).toBe(5)
    as('u-kit'); expect((await cancel(id, 'Plans changed')).j).toMatchObject({ cancelled: false }); expect(leaves()[0].status).toBe('approved'); expect((await mine())[0]).toMatchObject({ status: 'approved', can_cancel: null, cancel_asked: { why: 'Plans changed' }, notes: null })
    as('u-owner'); expect((await call(inbox, 'GET')).j.rows).toMatchObject([{ kind: 'leave-cancel', id, name: 'Kit Lane', note: 'Plans changed' }])
    expect((await reply(id, { status: 'cancelled' })).j).toMatchObject({ back: { back: 5, missed: [] } }); expect(absent()).toBe(0); expect((await call(inbox, 'GET')).j.count).toBe(0); expect((await loadLeaveBalances('b1', KIT))[0].remaining_days).toBe(before)
  })
  it('a no to cancelling keeps the leave and is no longer waiting', async () => {
    await call(ask, 'POST', week); const id = leaves()[0].id; as('u-owner'); await reply(id, { status: 'approved' }); as('u-kit'); await cancel(id); as('u-owner'); expect((await reply(id, { keep: true })).status).toBe(200)
    expect(leaves()[0].status).toBe('approved'); expect((await call(inbox, 'GET')).j.count).toBe(0); as('u-kit'); expect((await mine())[0]).toMatchObject({ can_cancel: 'ask', cancel_asked: null })
  })
  it('a no carries its reason to the person, and when it was answered', async () => {
    await call(ask, 'POST', { ...week, notes: 'Trip' }); as('u-owner'); await reply(leaves()[0].id, { status: 'declined', reason: 'Three are away' }); expect(leaves()[0]).toMatchObject({ status: 'rejected', approved_at: expect.any(String) })
    as('u-kit'); expect((await mine())[0]).toMatchObject({ status: 'declined', declined_because: 'Three are away', notes: 'Trip', can_cancel: null })
  })
  it('a manager can cancel only what was asked for; leave on a pay run is not cancelled', async () => {
    await call(ask, 'POST', week); const id = leaves()[0].id; as('u-lee'); expect((await reply(id, { status: 'approved' })).status).toBe(200); expect((await reply(id, { status: 'cancelled' })).status).toBe(403); expect((await reply(id, { status: 'declined' })).status).toBe(403)
    as('u-kit'); await cancel(id); as('u-owner'); expect((await call(makeRun, 'POST', { period_start: day(1), period_end: day(7) })).status).toBe(201)
    const r = await reply(id, { status: 'cancelled' }); expect(r.status).toBe(409); expect(r.j.error).toMatch(/already on a pay run/); expect(leaves()[0].status).toBe('approved')
  })
  it('a failed read says so, never "no requests"', async () => {
    // Each read of the leave table fails on its own, so no other read's failure can stand in for it.
    let fired = 0
    for (let n = 1; n <= 4; n++) { let at = 0, hit = false; state.fail = (t, op) => (t === 'staff_leave' && op === 'select' && ++at === n ? ((hit = true), 'timeout') : null); const r = await call(list, 'GET').catch(() => ({ status: 500, j: {} as J })); if (hit) { fired++; expect(r.status).toBe(500); expect(r.j.leave).toBeUndefined() } }
    expect(fired).toBeGreaterThan(1)
  })
})
