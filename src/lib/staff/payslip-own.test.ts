import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-8 (bar 17) — a person's own pay slip: "Paid" only when somebody has marked it, no penalty line that is only rounding, the leave balance,
 * family violence leave never named, a PDF with every line, and the older address.
 *
 * MUTATION CHECKS (each run, each went red; list in reports/team8/leave.md): S1 approval counts as paid · S2 rounding shown as a penalty · S3 a real penalty
 * hidden as rounding · S4 family violence leave named · S5 its money left off the slip · S6 someone else's slip as a PDF · S7 a balance that could not
 * be read shown as none · S8 a draft marked as paid · S9 a day to come · S10 the older address back on the owner's page · S11 a line left out of the PDF.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
const went = vi.hoisted(() => ({ to: '' }))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { went.to = to } }))

import { buildPayslip, slipState } from './payslip'
import { paidOn, withPaid } from './pay-paid'
import { payslipRows } from './payslip-pdf'
import type { PayrollLineItem } from './payroll'
import { reset, rowsOf, state } from './team3-fake-db'
import { GET as slips } from '@/app/api/staff/payslips/me/route'
import { GET as pdf } from '@/app/api/staff/payslips/me/pdf/route'
import { POST as paid } from '@/app/api/staff/payroll/[id]/paid/route'
import OldPage from '@/app/staff/payslip/[run_id]/page'

type J = Record<string, any>
const uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, KIT = uid(1), MIA = uid(2), RUN = uid(20), OLD = uid(21)
const line = (x: J = {}) => ({ staff_member_id: KIT, staff_name: 'Kit Lane', employment_type: 'full_time', hours_worked: 7.45, hourly_rate_cents: 2951, gross_pay_cents: 21985, wages_cents: 21985, allowances_cents: 0, leave_pay_cents: 0, tax_withheld_cents: 2000, super_cents: 2638, superannuation_rate: 12, net_pay_cents: 19985, ytd_gross_cents: 21985, timesheet_ids: ['a', 'b'], ...x }) as unknown as PayrollLineItem
const run = { id: RUN, period_start: '2027-02-01', period_end: '2027-02-07', status: 'approved', paid_on: null }, shop = { name: 'Shop', abn: '12 345' }
const slip = (x: J = {}, r: J = {}) => buildPayslip({ ...run, ...r }, line(x), shop, 'Good Super')

describe('what the slip says', () => {
  it('a cent of rounding is not a penalty rate, and the slip still adds up', () => {
    expect(Math.round(7.45 * 2951)).toBe(21985); const p = slip({ gross_pay_cents: 21986, wages_cents: 21986 }); expect(p.penalties_cents).toBe(0); expect(p.ordinary.cents).toBe(21986)
    const split = slip({ gross_pay_cents: 21990, wages_cents: 21990, timesheet_ids: [], pay_lines: [{ type: 'ordinary', label: 'Ordinary', hours: 7.45, rate_cents: 2951, cents: 21990, reason: 'x', shifts: 1 }] }); expect(split.penalties_cents).toBe(0); expect(split.ordinary.cents).toBe(21990)
  })
  it('a real one is kept, however small, when the split says so', () => {
    const p = slip({ gross_pay_cents: 21986, wages_cents: 21986, pay_lines: [{ type: 'ordinary', label: 'Ordinary', hours: 7.45, rate_cents: 2951, cents: 21985, reason: 'x', shifts: 1 }, { type: 'evening', label: 'Evening', hours: .01, rate_cents: 100, cents: 1, reason: 'x', shifts: 1 }] }); expect(p.penalties_cents).toBe(1)
    expect(slip({ gross_pay_cents: 25000, wages_cents: 25000 }).penalties_cents).toBe(3015)
  })
  it('family violence leave is never named: its hours and money are ordinary hours, and the slip still adds up', () => {
    for (const leave_type of ['family_violence', 'fdv', 'Paid Domestic']) {
      const p = slip({ gross_pay_cents: 21985 + 22428, leave_pay_cents: 22428, leave_items: [{ leave_type, hours: 7.6, cents: 22428 }] }), text = JSON.stringify([p, payslipRows(p)])
      expect(text).not.toMatch(/family|domestic|violence|fdv/i); expect(p.leave).toEqual([]); expect(p.ordinary).toMatchObject({ hours: 15.05, cents: 21985 + 22428 }); expect(p.ordinary.cents + p.penalties_cents).toBe(p.gross_cents)
    }
    expect(slip({ leave_items: [{ leave_type: 'some_new_kind', hours: 1, cents: 100 }] }).leave[0].label).toBe('Other leave')
  })
  it('says what is true of the money', () => { expect(slipState(slip())).toBe('Approved, not marked as paid yet'); expect(slipState(slip({}, { status: 'draft' }))).toMatch(/^Draft/); expect(slipState(slip({}, { paid_on: '2027-02-09' }))).toBe('Paid 09/02/2027'); expect(slip().missing.join(' ')).toContain('not marked as paid yet, so there is no payment date') })
  it('the paid line sits beside the run’s other notes', () => { const n = withPaid('Left out: 2 timesheets', '2027-02-09'); expect(n).toBe('Left out: 2 timesheets\nMarked as paid on 2027-02-09'); expect(paidOn(n)).toBe('2027-02-09'); expect(paidOn(withPaid(n, '2027-02-10'))).toBe('2027-02-10'); expect(withPaid(n, '2027-02-10').match(/Marked/g)).toHaveLength(1); expect(paidOn(null)).toBeNull() })
})

const call = async (f: unknown, method: string, body?: J, url = 'http://t/x', ctx?: unknown) => (f as (r: Request, c?: unknown) => Promise<Response>)(new Request(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), ctx)
const as = (u: string) => { state.user = { id: u } }, mine = async () => (await call(slips, 'GET')).json() as Promise<J>, mark = (on: string, id = RUN) => call(paid, 'POST', { on }, undefined, { params: { id } })
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-02-10T01:00:00Z')); vi.spyOn(console, 'error').mockImplementation(() => {})
  const m = (id: string, first: string, user: string) => ({ id, business_id: 'b1', user_id: user, portal_enabled: true, first_name: first, last_name: 'Lane', status: 'active', employment_type: 'full_time', pay_type: 'hourly', pay_rate_cents: 2951, start_date: '2026-01-05', custom_fields: { hr: { super_fund: { name: 'Good Super' } } } })
  const r = (id: string, status: string, lines: unknown[]) => ({ id, business_id: 'b1', period_start: '2027-02-01', period_end: '2027-02-07', status, approved_at: status === 'approved' ? '2027-02-08T03:00:00Z' : null, line_items: lines, notes: 'Left out: nothing', updated_at: 'v1' })
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Shop', abn: '12 345', industry: 'cafe', business_state: 'VIC', timezone: 'Australia/Melbourne', created_at: '2026-01-01T00:00:00Z' }],
    staff_members: [m(KIT, 'Kit', 'u-kit'), m(MIA, 'Mia', 'u-mia')], payroll_runs: [r(RUN, 'approved', [line({ deduction_items: [{ label: 'Union fee', cents: 1000, paid_to: 'The union' }], allowance_items: [{ label: 'Laundry', cents: 1500 }] })]), r(OLD, 'draft', [line()])],
    staff_leave_balances: [{ id: uid(40), business_id: 'b1', staff_member_id: KIT, leave_type: 'annual', year: 2027, opening_balance_days: 10, accrued_days: 0, adjusted_days: 0, taken_days: 0, created_at: '2027-02-09T00:00:00Z', updated_at: null }],
    staff_leave: [], pos_timesheets: [], audit_logs: [], agent_settings: [], pos_rosters: [], staff_shifts: [], pay_corrections: [], timesheet_edits: [], pay_periods: [],
  })
  as('u-kit')
})

describe('my pay slips', () => {
  it('are "paid" once the owner says so, with the day', async () => {
    const one = await mine(); expect(one.payslips).toHaveLength(1); expect(one.payslips[0]).toMatchObject({ paid_on: null, approved: true, approved_on: '2027-02-08' })
    as('u-owner'); expect((await mark('2027-02-09')).status).toBe(200); expect(rowsOf('payroll_runs')[0].notes).toBe('Left out: nothing\nMarked as paid on 2027-02-09'); expect(rowsOf('payroll_runs')[0]).toMatchObject({ status: 'approved', paid_on: '2027-02-09', paid_marked_by: 'u-owner' })
    as('u-kit'); expect((await mine()).payslips[0].paid_on).toBe('2027-02-09')
  })
  it('only whoever runs pay may say so, of an approved run, and never of a day to come', async () => {
    expect((await mark('2027-02-09')).status).toBeGreaterThanOrEqual(400); as('u-owner'); expect((await mark('2027-02-11')).status).toBe(400); expect((await mark('2027-01-30')).status).toBe(400); const early = await mark('2027-02-09', OLD); expect(early.status).toBe(409); expect((await early.json()).error).toBe('Approve the pay run first.'); expect(rowsOf('payroll_runs').map(r => r.notes)).toEqual(['Left out: nothing', 'Left out: nothing'])
  })
  it('carry the leave left today; when it cannot be read that is said, not shown as none', async () => {
    const l = (await mine()).leave_left; expect(l).toMatchObject({ as_at: '2027-02-10', rows: [{ leave_type: 'annual', label: 'Annual leave' }] }); expect(l.rows[0].days).toBeGreaterThanOrEqual(10)
    state.fail = t => (t === 'staff_leave_balances' ? 'timeout' : null); const j = await mine(); expect(j.leave_left).toBeNull(); expect(j.payslips).toHaveLength(1)
  })
  it('save as a PDF with every line on it, and only their own', async () => {
    const get = (id: string) => call(pdf, 'GET', undefined, `http://t/x?run=${id}`), r = await get(RUN); expect(r.status).toBe(200); expect(r.headers.get('content-type')).toBe('application/pdf'); expect(r.headers.get('content-disposition')).toBe('attachment; filename="pay-slip-2027-02-01-to-2027-02-07.pdf"')
    const text = Buffer.from(await r.arrayBuffer()).toString('latin1'); expect(text.startsWith('%PDF-1.4')).toBe(true); expect(text).not.toContain('undefined'); for (const w of ['Shop', '12 345', 'Kit Lane', '7.45 hours at $29.51', '$219.85', 'Laundry', '$15.00', 'Union fee', 'The union', '-$10.00', '-$20.00', '$199.85', 'Good Super', '$26.38', 'Leave left on', 'not marked as paid']) expect(text).toContain(w)
    expect((await get(OLD)).status).toBe(404); as('u-mia'); expect((await get(RUN)).status).toBe(404); state.user = null; expect((await get(RUN)).status).toBe(401)
  })
  it('the older address opens their own slips, never the owner’s page', async () => { await OldPage({ params: { run_id: 'a b' } }); expect(went.to).toBe('/staff/payslips?run=a%20b') })
})
