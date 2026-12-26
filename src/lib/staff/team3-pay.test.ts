import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 item 5 — the complete pay run and early pay. The pure rules first, then the whole path through the real routes and
 * the real pay-run builder against the fake database that refuses what production refuses.
 *
 * MUTATION CHECK (RUN-TEAM-3.md): letting applyPayExtras take a deduction with no written authorisation turned
 * "a deduction with no written authorisation is not taken" red.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({ getRevenueForWindow: async () => ({ revenue: 4200, transaction_count: 180 }) }))
vi.mock('@/lib/security/export-watch', () => ({ recordDataExport: vi.fn(async () => ({ ok: true })) }))

import { reset, rowsOf, state } from './team3-fake-db'
import { withholdingCents } from './pay-tax'
import { applyPayExtras, finalPayEstimate, superDueDate } from './pay-extras'
import { buildPayslip } from './payslip'
import { stpData, summaryCsv, superCsv } from './pay-files'
import { authorisationText, availability, cashEffect, DEFAULT_SETTINGS, nextPayDay, normaliseEarlyPay, tipShare } from './early-pay'
import { ownerView, staffView, withdrawAuthorisation } from './early-pay-store'
import { payStart, taxByPeriod } from './early-pay-tax'
import { approvePayrollRunOnce } from './approve-payroll-run'
import { lodgeStp, payoutConnected, stpLodgingConnected } from './pay-connect'
import { buildPayrollRun, type PayrollLineItem } from './payroll'
import type { PayItem } from './person-hr'
import { GET as earlyOwnerGet, PUT as earlyOwnerPut } from '@/app/api/staff/early-pay/route'
import { POST as earlyDecide } from '@/app/api/staff/early-pay/[id]/route'
import { GET as earlyMeGet, POST as earlyMePost } from '@/app/api/staff/early-pay/me/route'
import { GET as myPayslips } from '@/app/api/staff/payslips/me/route'
import { GET as runPayslips } from '@/app/api/staff/payroll/[id]/payslips/route'
import { GET as runFiles } from '@/app/api/staff/payroll/[id]/files/route'
import { POST as runLodge } from '@/app/api/staff/payroll/[id]/lodge/route'
import { PUT as payItemsPut } from '@/app/api/staff/pay-items/route'

type H = (req: Request, ctx?: unknown) => Promise<Response>
const call = async (h: unknown, method: string, body?: unknown, ctx?: unknown, url = 'http://t/x') => {
  const res = await (h as H)(new Request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), ctx)
  const text = await res.text(); let json: Record<string, unknown> = {}
  try { json = JSON.parse(text) } catch { /* a file */ }
  return { status: res.status, json, text }
}
const as = (id: string) => { state.user = { id } }
const line = (over: Partial<PayrollLineItem> = {}): PayrollLineItem => ({ staff_member_id: 'sam', staff_name: 'Sam Ortiz', position: 'Barista', employment_type: 'casual', pay_frequency: 'weekly', hours_worked: 10, hourly_rate_cents: 3500, gross_pay_cents: 40000, tax_withheld_cents: withholdingCents(40000, 'weekly', true), superannuation_rate: 12, super_cents: 4800, net_pay_cents: 40000 - withholdingCents(40000, 'weekly', true), allowances_cents: 0, timesheet_ids: ['t1'], ytd_gross_cents: 40000, bank_bsb: '063000', bank_account: '12345678', bank_account_name: 'Sam Ortiz', tax_free_threshold: true, ...over })
const item = (over: Partial<PayItem>): PayItem => ({ id: 'i', kind: 'allowance', label: 'Laundry', cents: 500, per: 'pay', super: true, paid_to: null, authorised_on: null, authorised_by: null, withdrawn_on: null, ...over })

describe('what a pay run adds after the hours are priced', () => {
  it('nothing to add leaves the line exactly as it was', () => {
    const l = line()
    expect(applyPayExtras(l, { items: [], leave: [], early: [] })).toBe(l)
  })
  it('allowances and paid leave are in gross, tax and super; the working is kept', () => {
    const out = applyPayExtras(line(), { items: [item({ cents: 500, per: 'pay' }), item({ id: 'k', label: 'Tools', cents: 100, per: 'hour', super: false })], leave: [{ leave_type: 'annual', days: 1, hours: 7.6, rate_cents: 3000, why_not: null }], early: [] })
    expect(out.wages_cents).toBe(40000)
    expect(out.allowances_cents).toBe(500 + 1000)
    expect(out.leave_pay_cents).toBe(22800)
    expect(out.gross_pay_cents).toBe(40000 + 1500 + 22800)
    expect(out.tax_withheld_cents).toBe(withholdingCents(64300, 'weekly', true))
    expect(out.super_cents).toBe(Math.round((40000 + 22800 + 500) * 0.12))     // the owner said no super on the tools allowance
    expect(out.net_pay_cents).toBe(64300 - out.tax_withheld_cents)
    expect(out.ytd_gross_cents).toBe(40000 + 24300)
  })
  it('leave Aria cannot price is said, never paid as a guess', () => {
    const out = applyPayExtras(line(), { items: [], leave: [{ leave_type: 'annual', days: 2, hours: null, rate_cents: 3000, why_not: 'their usual day length is not set (Leave → Balances)' }], early: [] })
    expect(out.gross_pay_cents).toBe(40000)
    expect(out.pay_notes).toEqual(['Annual leave (2 days) was not paid here: their usual day length is not set (Leave → Balances).'])
  })
  it('a deduction with no written authorisation is not taken, and a withdrawn one stops', () => {
    const net = line().net_pay_cents
    const none = applyPayExtras(line(), { items: [item({ kind: 'deduction', label: 'Staff meals', cents: 2000 })], leave: [], early: [] })
    expect(none.net_pay_cents).toBe(net)
    expect(none.deduction_items).toBeUndefined()
    expect(none.pay_notes?.[0]).toBe('Staff meals ($20.00) was not taken: there is no written authorisation from Sam Ortiz on record.')
    const ok = applyPayExtras(line(), { items: [item({ kind: 'deduction', label: 'Staff meals', cents: 2000, authorised_on: '2026-12-01', paid_to: 'Sip Cafe' })], leave: [], early: [] })
    expect(ok.net_pay_cents).toBe(net - 2000)
    // TEAM-7 (25 Dec 2026) — the stored item now also carries the pay item's id, so the same deduction is not taken by a second run over the same dates.
    expect(ok.deduction_items).toEqual([{ label: 'Staff meals', cents: 2000, paid_to: 'Sip Cafe', id: ok.deduction_items![0].id }])
    expect(ok.deduction_items![0].id).toBeTruthy()
    const gone = applyPayExtras(line(), { items: [item({ kind: 'deduction', label: 'Staff meals', cents: 2000, authorised_on: '2026-12-01', withdrawn_on: '2026-12-10' })], leave: [], early: [] })
    expect(gone.net_pay_cents).toBe(net)
    expect(gone.pay_notes?.[0]).toMatch(/withdrew the authorisation on 2026-12-10/)
  })
  it('a pay never goes below zero: what cannot come off carries, and is said', () => {
    const small = line({ hours_worked: 2, gross_pay_cents: 7000, tax_withheld_cents: 0, net_pay_cents: 7000 })
    const out = applyPayExtras(small, { items: [item({ kind: 'deduction', label: 'Uniform', cents: 3000, authorised_on: '2026-12-01' })], leave: [], early: [{ id: 'e1', cents: 10000, paid_on: '2026-12-16' }] })
    expect(out.net_pay_cents).toBe(0)
    expect(out.early_pay).toEqual([{ id: 'e1', cents: 7000 - out.tax_withheld_cents - 3000, paid_on: '2026-12-16' }])
    expect(out.pay_notes?.join(' ')).toMatch(/carries to the next, because a pay never goes below zero/)
  })
})

// M15 (26 Dec 2026) — this asserted Monday to Friday with no holidays skipped, because the page read on 23 December did not say what a business day
// is. The Act does (SGAA 1992 s 6(1)): a public holiday for the whole of any state or territory is not one. So both dates move later.
describe('Payday Super (ato.gov.au and legislation.gov.au, read 26 Dec 2026)', () => {
  it('is due 7 business days after pay day, public holidays not counted', () => {
    expect(superDueDate('2026-12-18')).toEqual({ due: '2026-12-31', rule: 'payday_super' })   // 21, 22, 23, 24, 29, 30, 31 December
    expect(superDueDate('2026-12-21')).toEqual({ due: '2027-01-04', rule: 'payday_super' })
    expect(superDueDate('2026-06-26')).toMatchObject({ due: null, rule: 'quarterly' })          // before 1 July 2026: not guessed
  })
})

describe('a pay slip with what Fair Work asks for', () => {
  const run = { id: 'r1', period_start: '2026-12-14', period_end: '2026-12-20', status: 'approved', paid_on: '2026-12-21' }
  it('shows the rate, hours and amount, what is on top of them, deductions with where they went, and super with the fund', () => {
    const l = applyPayExtras(line({ gross_pay_cents: 40000 }), { items: [item({}), item({ id: 'd', kind: 'deduction', label: 'Staff meals', cents: 2000, authorised_on: '2026-12-01', paid_to: 'Sip Cafe' })], leave: [], early: [{ id: 'e1', cents: 5000, paid_on: '2026-12-16' }] })
    const p = buildPayslip(run, l, { name: 'Sip Cafe Pty Ltd', abn: '12 345 678 901' }, 'Hostplus')
    expect(p).toMatchObject({ employer: { name: 'Sip Cafe Pty Ltd', abn: '12 345 678 901' }, employee: 'Sam Ortiz', period: { from: '2026-12-14', to: '2026-12-20' }, paid_on: '2026-12-21', gross_cents: 40500, ordinary: { rate_cents: 3500, hours: 10, cents: 35000 }, penalties_cents: 5000, casual_note: 'The hourly rate includes casual loading.' })
    expect(p.allowances).toEqual([{ label: 'Laundry', cents: 500 }])
    expect(p.deductions).toEqual([{ label: 'Staff meals', cents: 2000, paid_to: 'Sip Cafe' }])
    expect(p.early_pay).toEqual([{ label: 'Early pay you already received on 16/12/2026', cents: 5000 }])
    expect(p.super).toEqual({ cents: l.super_cents, rate: 12, fund: 'Hostplus' })
    expect(p.net_cents).toBe(40500 - l.tax_withheld_cents - 2000 - 5000)
    expect(p.missing).toEqual([])
  })
  it('lists what is missing in words rather than printing a blank', () => {
    const p = buildPayslip({ ...run, status: 'draft', paid_on: null }, line(), { name: 'Sip Cafe', abn: null }, null)
    expect(p.missing).toEqual(['The business ABN is not recorded (Settings → Business Profile).', 'This pay run is not approved yet, so there is no payment date.', 'Sam Ortiz’s super fund is not recorded. A pay slip must name it (a new employee’s first slips can leave it off for 14 days).'])
  })
})

describe('files for other software', () => {
  const run = { id: 'r1', period_start: '2026-12-14', period_end: '2026-12-20', paid_on: '2026-12-21' }
  const people = { sam: { staff_member_id: 'sam', employment_type: 'casual', date_of_birth: '2000-01-01', start_date: '2026-01-10', tfn_on_file: true, fund: null } }
  it('STP data names every amount, carries no tax file number and claims no ATO codes', () => {
    const j = stpData(run, [line()], { name: 'Sip', abn: '123' }, people), text = JSON.stringify(j)
    expect(j.ato_codes_included).toBe(false)
    expect(j.payees[0]).toMatchObject({ name: 'Sam Ortiz', employment_basis: 'casual', tfn_on_file: true, gross: '400.00', payg_withheld: (line().tax_withheld_cents / 100).toFixed(2), super_guarantee: '48.00' })
    expect(text).not.toMatch(/tax_file_number/)
    expect(j.notes.join(' ')).toMatch(/Overtime is inside "wages" and is not separated/)
  })
  it('the super file carries the date it must arrive by, and says what is missing per person', () => {
    const rows = superCsv(run, [line()], { name: 'Sip', abn: '123' }, people).split('\n')
    expect(rows[0]).toContain('"Must reach the fund by"')
    expect(rows[1]).toContain('"2027-01-04"')   // M15: public holidays are not business days
    expect(rows[1]).toContain('"No super fund recorded"')
    expect(summaryCsv('myob', run, [line()]).split('\n')[1]).toMatch(/^"Ortiz","Sam","2026-12-14","2026-12-20","10.00","35.00","400.00"/)
  })
  it('outside connections are inert until a key is added', async () => {
    expect(stpLodgingConnected()).toBe(false)
    expect(payoutConnected()).toBe(false)
    expect(await lodgeStp({}, 'r1')).toEqual({ status: 'not_connected' })
  })
})

describe('early pay: which pay a shift belongs to', () => {
  it('follows on from the last run, else Mondays; fortnights and months too', () => {
    expect(payStart('2026-12-16', 'weekly', null, '2026-12-02')).toBe('2026-12-14')
    expect(payStart('2026-12-16', 'weekly', '2026-12-09', '2026-12-10')).toBe('2026-12-10')      // a Thursday-to-Wednesday week
    expect(payStart('2026-12-16', 'fortnightly', null, '2026-12-02')).toBe('2026-12-14'); expect(payStart('2026-12-13', 'fortnightly', null, '2026-12-02')).toBe('2026-11-30')
    expect(payStart('2026-12-01', 'weekly', '2026-12-13', '2026-12-01')).toBe('2026-11-30')      // before the last run, still its own week
    expect(payStart('2026-12-31', 'monthly', null, '2026-11-20')).toBe('2026-12-01')
    expect(taxByPeriod([], 'weekly', true, null)).toBe(0)
    expect(taxByPeriod([{ date: '2026-12-02', cents: 100000 }, { date: '2026-12-09', cents: 100000 }], 'fortnightly', true, null)).toBe(withholdingCents(200000, 'fortnightly', true))
  })
})

describe('early pay: the rules', () => {
  const on = { ...DEFAULT_SETTINGS, on: true }, adult = { active: true, date_of_birth: '2000-01-01', guardian_agreed_on: null }
  const ask = (over: Partial<Parameters<typeof availability>[0]> = {}) => availability({ settings: on, today: '2026-12-16', person: adult, earned_cents: 40000, tax_estimate_cents: 4000, out_cents: 0, ...over })
  it('is off by default, with 50% as the share once on', () => {
    expect(normaliseEarlyPay(null).settings).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS).toMatchObject({ on: false, share_pct: 50, auto_approve: false })
    expect(ask({ settings: DEFAULT_SETTINGS }).why_not).toBe('Early pay is not switched on at your workplace.')
  })
  it('is a share of pay already earned, after estimated tax, less what is already out', () => {
    expect(ask()).toMatchObject({ available_cents: 18000, why_not: null, after_tax_cents: 36000 })
    expect(ask({ out_cents: 10000 }).available_cents).toBe(8000)
    expect(ask({ out_cents: 18000 })).toMatchObject({ available_cents: 0, why_not: 'You have already taken what is available before pay day.' })
    expect(ask({ settings: { ...on, max_request_cents: 5000 } }).available_cents).toBe(5000)
    expect(ask({ settings: { ...on, max_period_cents: 12000 }, out_cents: 10000 }).available_cents).toBe(2000)
    expect(ask({ earned_cents: 0, tax_estimate_cents: 0 }).why_not).toBe('Nothing earned yet since your last pay.')
  })
  it('an unknown rate, an unknown birthday or a minor without a guardian’s agreement means no early pay, with the reason', () => {
    expect(ask({ earned_cents: null }).why_not).toMatch(/no pay rate on file, so what you have earned is unknown/)
    expect(ask({ person: { ...adult, date_of_birth: null } }).why_not).toMatch(/date of birth is not on file/)
    expect(ask({ person: { ...adult, date_of_birth: '2010-03-01' } }).why_not).toMatch(/under 18, so a parent or guardian has to agree in writing/)
    expect(ask({ person: { ...adult, date_of_birth: '2010-03-01', guardian_agreed_on: '2026-12-01' } }).available_cents).toBe(18000)
    expect(ask({ person: { ...adult, active: false } }).available_cents).toBeNull()
  })
  it('closes before pay day when the owner says so', () => {
    const s = { ...on, pay_day_anchor: '2026-12-03', pay_every_days: 14 as const, blackout_days: 2 }
    expect(nextPayDay(s, '2026-12-16')).toBe('2026-12-17')
    expect(nextPayDay(s, '2026-12-18')).toBe('2026-12-31')
    expect(nextPayDay(on, '2026-12-16')).toBeNull()
    expect(ask({ settings: s }).why_not).toBe('Pay day is in 1 day, so early pay is closed until then.')
    expect(ask({ settings: s, today: '2026-12-18' }).available_cents).toBe(18000)
  })
  it('the authorisation states the amount, the purpose, no fee, and that it can be withdrawn in writing at any time', () => {
    const t = authorisationText({ employee: 'Sam Ortiz', employer: 'Sip Cafe', amount_cents: 10000, today: '2026-12-16' })
    for (const must of ['Sam Ortiz', 'Sip Cafe', '$100.00', 'agree in writing', 'from my next pay', 'no fee and no interest', 'for my benefit', 'withdraw this agreement in writing at any time', '16/12/2026']) expect(t).toContain(must)
  })
  it('the owner sees the effect on the week’s cash, and unknown stays unknown', () => {
    expect(cashEffect({ amount_cents: 10000, takings_7d_cents: 420000, bills_7d_cents: 150000, other_waiting_cents: 5000 })).toBe('This pays $100.00 of the next pay run now. The pay run total does not change. The till took $4,200.00 in the last 7 days. Bills on record due in the next 7 days: $1,500.00. Other early pay waiting or approved and not yet paid: $50.00. That leaves $2,550.00 of the week’s takings.')
    expect(cashEffect({ amount_cents: 10000, takings_7d_cents: null, bills_7d_cents: null, other_waiting_cents: 0 })).toMatch(/could not be read\. Aria has no unpaid bills on record/)
  })
  it('tips are a separate line, and unknown until the owner says how they are shared', () => {
    expect(tipShare({ tips_split: null }, 8000, 10, 40)).toMatchObject({ cents: null })
    expect(tipShare({ tips_split: null }, 8000, 10, 40).note).toMatch(/\$80\.00 in tips.*Your share is unknown/)
    expect(tipShare({ tips_split: 'by_hours' }, 8000, 10, 40).cents).toBe(2000)
    expect(tipShare({ tips_split: 'by_hours' }, 0, 10, 40).cents).toBe(0)
  })
  it('final pay says what it knows and lists what to take to the accountant', () => {
    const f = finalPayEstimate({ name: 'Ana', annual_days: 10, day_hours: 7.6, rate_cents: 3000, early_pay_owing_cents: 5000 })
    expect(f.leave_cents).toBe(228000)
    expect(f.lines[0]).toBe('Unused annual leave: 10 days = 76 hours at $30.00 = $2280.00, before tax.')
    expect(f.lines.join(' ')).toMatch(/Aria will not take it from a final pay by itself/)
    expect(f.check).toContain('Tax on a termination payment: it is not taxed like ordinary pay')
    expect(finalPayEstimate({ name: 'Ana', annual_days: null, day_hours: 7.6, rate_cents: 3000, early_pay_owing_cents: 0 }).leave_cents).toBeNull()
  })
})

describe('the whole path, against the fake database', () => {
  // Melbourne is UTC+11 in December. Two finished 5-hour weekday shifts at $35 = $350 earned.
  const at = (day: number, hhmm: string) => new Date(Date.UTC(2026, 11, day, Number(hhmm.slice(0, 2)) - 11, Number(hhmm.slice(3)))).toISOString()
  const NOW = new Date('2026-12-16T05:00:00Z')   // Wednesday 16 Dec, 4 pm in Melbourne
  const TAX = withholdingCents(35000, 'weekly', true), HALF = Math.floor((35000 - TAX) / 2)
  const SAM = '00000000-0000-4000-8000-0000000000a1', KIT = '00000000-0000-4000-8000-0000000000a2'
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW)
    reset({
      businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Sip Cafe', abn: '12 345 678 901', industry: 'liquor store', business_state: 'VIC', timezone: 'Australia/Melbourne' }],
      staff_members: [
        { id: SAM, business_id: 'b1', user_id: 'u-sam', first_name: 'Sam', last_name: 'Ortiz', position: 'Barista', status: 'active', end_date: null, portal_enabled: true, employment_type: 'casual', pay_type: 'hourly', pay_rate_cents: 3500, pay_frequency: 'weekly', tax_free_threshold: true, superannuation_rate: 12, date_of_birth: '2000-01-01', tax_file_number: '123456782', bank_bsb: '063000', bank_account_number: '12345678', custom_fields: {}, updated_at: '2026-12-01T00:00:00Z' },
        { id: KIT, business_id: 'b1', user_id: 'u-kit', first_name: 'Kit', last_name: 'Lane', position: 'Barista', status: 'active', end_date: null, portal_enabled: true, employment_type: 'casual', pay_type: 'hourly', pay_rate_cents: 3500, pay_frequency: 'weekly', tax_free_threshold: true, superannuation_rate: 12, date_of_birth: null, custom_fields: {}, updated_at: '2026-12-01T00:00:00Z' },
      ],
      pos_timesheets: [14, 15].flatMap(d => [SAM, KIT].map((who, i) => ({ id: `t${d}${i}`, business_id: 'b1', staff_member_id: who, staff_name: i ? 'Kit Lane' : 'Sam Ortiz', clock_in: at(d, '09:00'), clock_out: at(d, '14:00'), break_minutes: 0, break_type: 'unpaid', hours_worked: 5, pay_rate_cents: 3500, total_pay_cents: 17500, approved: true, status: 'approved', allowances: [] }))),
    })
  })
  const turnOn = async () => { as('u-owner'); return call(earlyOwnerPut, 'PUT', { on: true }) }
  const samAsks = async (cents: number) => { as('u-sam'); return call(earlyMePost, 'POST', { amount_cents: cents, authorise: true, typed_name: 'Sam Ortiz' }) }
  const firstId = () => String(((rowsOf('agent_settings').find(r => r.agent_type === 'early_pay')!.config as { requests: Array<{ id: string }> }).requests[0]).id)
  const payEarly = async (cents = 10000) => { await turnOn(); await samAsks(cents); as('u-owner'); const id = firstId(); await call(earlyDecide, 'POST', { action: 'approve' }, { params: { id } }); await call(earlyDecide, 'POST', { action: 'paid', how: 'own_bank' }, { params: { id } }); return id }

  it('is off until the owner switches it on, and only the owner can', async () => {
    as('u-sam')
    expect((await call(earlyMeGet, 'GET')).json).toMatchObject({ on: false, available_cents: null, why_not: 'Early pay is not switched on at your workplace.' })
    expect((await samAsks(5000)).status).toBe(409)
    expect((await call(earlyOwnerPut, 'PUT', { on: true })).status).toBe(403)
    expect((await call(earlyOwnerGet, 'GET')).status).toBe(403)
    expect((await turnOn()).json).toMatchObject({ ok: true, settings: { on: true, share_pct: 50 } })
    expect(rowsOf('audit_logs')[0]).toMatchObject({ action: 'team.early_pay_settings', user_id: 'u-owner' })
  })
  it('MS-OFF-SWITCH: approving by itself, and early pay altogether, stop when the owner switches them off', async () => {
    const put = async (x: Record<string, unknown>) => { as('u-owner'); expect((await call(earlyOwnerPut, 'PUT', x)).status).toBe(200) }
    await put({ on: true, auto_approve: true }); expect((await samAsks(1000)).json).toMatchObject({ status: 'approved' })
    await put({ auto_approve: false }); expect((await samAsks(1000)).json).toMatchObject({ status: 'waiting' })
    await put({ on: false }); const was = JSON.stringify(rowsOf('agent_settings')); expect((await samAsks(1000)).status).toBe(409); expect(JSON.stringify(rowsOf('agent_settings'))).toBe(was)
  })
  it('shows what is earned and available from real hours, with the wording to be signed', async () => {
    await turnOn(); as('u-sam')
    const v = (await call(earlyMeGet, 'GET')).json as { authorisation: { text: string } } & Record<string, unknown>
    expect(v).toMatchObject({ on: true, earned_cents: 35000, earned_hours: 10, tax_estimate_cents: TAX, available_cents: HALF, why_not: null, already_taken_cents: 0, fees: 'There is no fee and no interest. It is your own pay, early.' })
    expect(v.authorisation.text).toContain('Sip Cafe')
    as('u-kit')
    expect((await call(earlyMeGet, 'GET')).json.why_not).toMatch(/date of birth is not on file/)
  })
  it('a request needs the written authorisation, cannot exceed what is available, and waits for the owner', async () => {
    await turnOn(); as('u-sam')
    expect((await call(earlyMePost, 'POST', { amount_cents: 10000 })).status).toBe(400)                       // no authorisation
    expect((await samAsks(HALF + 1)).json.error).toBe(`The most you can take now is $${(HALF / 100).toFixed(2)}.`)
    const ok = await samAsks(10000)
    expect(ok).toMatchObject({ status: 201, json: { status: 'waiting' } })
    expect((await samAsks(HALF - 10000 + 1)).status).toBe(409)                                                 // what is out counts
    const stored = (rowsOf('agent_settings').find(r => r.agent_type === 'early_pay')!.config as { requests: Array<{ authorisation: { text: string; typed_name: string; hash: string } }> }).requests[0]
    expect(stored.authorisation.typed_name).toBe('Sam Ortiz')
    expect(stored.authorisation.text).toContain('$100.00')
    expect(stored.authorisation.hash).toMatch(/^[0-9a-f]{64}$/)
    as('u-sam')
    expect((await call(earlyDecide, 'POST', { action: 'approve' }, { params: { id: firstId() } })).status).toBe(403)   // nobody approves their own
  })
  it('the owner sees the cash effect, approves, pays from their own bank; no payout service means no payout', async () => {
    await turnOn(); await samAsks(10000); as('u-owner')
    const seen = (await call(earlyOwnerGet, 'GET')).json as { requests: Array<{ id: string; cash: string; signed_by: string }>; payout_connected: boolean }
    expect(seen.payout_connected).toBe(false)
    expect(seen.requests[0].cash).toBe('This pays $100.00 of the next pay run now. The pay run total does not change. The till took $4,200.00 in the last 7 days. Aria has no unpaid bills on record with a due date in the next 7 days, so it cannot say what else is due.')
    const id = seen.requests[0].id
    expect((await call(earlyDecide, 'POST', { action: 'paid', how: 'own_bank' }, { params: { id } })).status).toBe(409)   // not approved yet
    expect((await call(earlyDecide, 'POST', { action: 'approve' }, { params: { id } })).json).toMatchObject({ status: 'approved' })
    expect((await call(earlyDecide, 'POST', { action: 'paid', how: 'partner' }, { params: { id } })).json.error).toMatch(/No payout service is connected/)
    expect((await call(earlyDecide, 'POST', { action: 'paid', how: 'own_bank' }, { params: { id } })).json).toMatchObject({ status: 'paid' })
    expect((await call(earlyDecide, 'POST', { action: 'approve' }, { params: { id } })).status).toBe(409)                  // dealt with once
    expect(rowsOf('audit_logs').filter(a => a.action === 'team.early_pay_decided')).toHaveLength(2)
  })
  it('it comes off the next pay, appears on the pay slip, and is not taken twice', async () => {
    const id = await payEarly(10000)
    const lines = await buildPayrollRun('b1', '2026-12-14', '2026-12-20'), sam = lines.find(l => l.staff_member_id === SAM)!, kit = lines.find(l => l.staff_member_id === KIT)!
    expect(sam.gross_pay_cents).toBe(35000)
    expect(sam.early_pay).toEqual([{ id, cents: 10000, paid_on: '2026-12-16' }])
    expect(sam.net_pay_cents).toBe(35000 - TAX - 10000)
    expect(kit.early_pay).toBeUndefined()
    expect(kit.net_pay_cents).toBe(35000 - TAX)
    // The run is approved: what came off is read back from it, so the next run takes nothing more.
    rowsOf('payroll_runs').push({ id: '00000000-0000-4000-8000-0000000000d1', business_id: 'b1', period_start: '2026-12-14', period_end: '2026-12-20', status: 'approved', approved_at: '2026-12-21T01:00:00Z', stp_lodged_at: null, line_items: lines })
    // TEAM-7 (25 Dec 2026) — this line used to build the same week again and find Sam's line on it: the same hours in a second
    // run, which is the pay-twice fault. Hours already in a run are now left out, so the next run needs hours of its own.
    // What is asserted is unchanged: the next run takes no more early pay. The new timesheet is then removed from the
    // fake so the rest of this test reads the same data as before.
    expect((await buildPayrollRun('b1', '2026-12-14', '2026-12-20')).find(l => l.staff_member_id === SAM)).toBeUndefined()
    rowsOf('pos_timesheets').push({ ...rowsOf('pos_timesheets').find(t => t.staff_member_id === SAM)!, id: 'next', clock_in: at(16, '09:00'), clock_out: at(16, '14:00') })
    const next = (await buildPayrollRun('b1', '2026-12-14', '2026-12-20')).find(l => l.staff_member_id === SAM)!
    expect(next.timesheet_ids).toEqual(['next'])
    expect(next.early_pay).toBeUndefined()
    rowsOf('pos_timesheets').pop()
    as('u-sam')
    const mine = (await call(myPayslips, 'GET')).json.payslips as Array<{ employee: string; early_pay: unknown[]; net_cents: number; paid_on: string }>
    expect(mine).toHaveLength(1)                                                                               // their own line only
    expect(mine[0]).toMatchObject({ employee: 'Sam Ortiz', /* TEAM-8: approving moves no money, so it is not "paid" until somebody marks it */ paid_on: null, approved_on: '2026-12-21', net_cents: 35000 - TAX - 10000, early_pay: [{ label: 'Early pay you already received on 16/12/2026', cents: 10000 }] })
    expect((await call(earlyMeGet, 'GET')).json).toMatchObject({ earned_cents: 0, already_taken_cents: 0 })     // those hours are paid now
  })
  it('a withdrawn authorisation means nothing more is taken, and the owner is told', async () => {
    await payEarly(10000)
    expect(await withdrawAuthorisation('b1', SAM, NOW)).toMatchObject({ withdrawn_on: '2026-12-16' })
    const sam = (await buildPayrollRun('b1', '2026-12-14', '2026-12-20')).find(l => l.staff_member_id === SAM)!
    expect(sam.early_pay).toBeUndefined()
    expect(sam.net_pay_cents).toBe(35000 - TAX)
    expect((await ownerView('b1', NOW)).requests[0].flags[0]).toMatch(/withdrew their authorisation on 16\/12\/2026, so the \$100\.00 still out cannot be taken from their pay/)
  })
  // Reviewer, 24 Dec 2026: signing for a new advance used to wipe the withdrawal, so the old advance came off pay again.
  it('a withdrawal stays with the request it was made for: no new early pay until it is sorted out, and signing again never revives it', async () => {
    const old = await payEarly(5000)
    await withdrawAuthorisation('b1', SAM, NOW)
    as('u-sam'); const again = await samAsks(5000)
    expect(again.status).toBe(409); expect(again.json.error).toMatch(/withdrew your agreement with \$50\.00 still out/)
    expect((await call(earlyMeGet, 'GET')).json).toMatchObject({ available_cents: null, authorisation: { withdrawn_on: '2026-12-16' } })
    const settle = async (note: string) => { as('u-owner'); return call(earlyDecide, 'POST', { action: 'settled', note }, { params: { id: old } }) }
    expect((await settle('')).status).toBe(400); as('u-sam'); expect((await call(earlyDecide, 'POST', { action: 'settled', note: 'all good' }, { params: { id: old } })).status).toBe(403)
    expect((await settle('Paid back in cash')).status).toBe(200); expect((await settle('Paid back in cash')).status).toBe(409)
    expect((await samAsks(6000)).status).toBe(201)
    const doc = rowsOf('agent_settings').find(r => r.agent_type === 'early_pay')!.config as { requests: Array<{ id: string; status: string; withdrawn_on: string | null }> }, fresh = doc.requests[1].id
    expect(doc.requests.map(r => r.withdrawn_on)).toEqual(['2026-12-16', null])
    as('u-owner'); await call(earlyDecide, 'POST', { action: 'approve' }, { params: { id: fresh } }); await call(earlyDecide, 'POST', { action: 'paid', how: 'own_bank' }, { params: { id: fresh } })
    const sam = (await buildPayrollRun('b1', '2026-12-14', '2026-12-20')).find(l => l.staff_member_id === SAM)!
    expect(sam.early_pay).toEqual([{ id: fresh, cents: 6000, paid_on: '2026-12-16' }])
  })
  it('money that still comes off a pay cannot be called sorted out', async () => { const id = await payEarly(5000); as('u-owner'); expect((await call(earlyDecide, 'POST', { action: 'settled', note: 'let go' }, { params: { id } })).status).toBe(409) })
  it('a document from before keeps its withdrawals', () => {
    const q = { id: 'x', staff_member_id: 's', amount_cents: 100, status: 'paid' }
    expect(normaliseEarlyPay({ requests: [q, { ...q, id: 'y', withdrawn_on: null }], withdrawn: { s: '2026-12-01' } }).requests.map(r => r.withdrawn_on)).toEqual(['2026-12-01', null])
  })
  it('a pay run made before the withdrawal cannot be approved with that money on it', async () => {
    await payEarly(5000)
    const line_items = await buildPayrollRun('b1', '2026-12-14', '2026-12-20')
    rowsOf('payroll_runs').push({ id: 'run-w', business_id: 'b1', period_start: '2026-12-14', period_end: '2026-12-20', status: 'draft', line_items })
    const approve = () => approvePayrollRunOnce({ runId: 'run-w', currentStatus: 'draft', lineItems: line_items, fields: {} })
    await withdrawAuthorisation('b1', SAM, NOW)
    expect(await approve()).toMatchObject({ kind: 'error', status: 409, message: expect.stringMatching(/withdrew their agreement after this pay run was made/) })
    expect(rowsOf('payroll_runs').at(-1)!.status).toBe('draft')
  })
  it('the same early pay cannot come off two runs', async () => {
    await payEarly(5000)
    const line_items = await buildPayrollRun('b1', '2026-12-14', '2026-12-20'), go = (runId: string) => approvePayrollRunOnce({ runId, currentStatus: 'draft', lineItems: line_items, fields: {} })
    for (const id of ['run-1', 'run-2']) rowsOf('payroll_runs').push({ id, business_id: 'b1', period_start: '2026-12-14', period_end: '2026-12-20', status: 'draft', line_items })
    expect(await go('run-1')).toEqual({ kind: 'approved' }); expect(await go('run-2')).toMatchObject({ status: 409 })
  })
  it('hours over two pays are taxed as two pays', async () => {
    await turnOn()
    rowsOf('pos_timesheets').push(...[7, 8, 9].map(d => ({ ...rowsOf('pos_timesheets').find(t => t.staff_member_id === SAM)!, id: 'w' + d, clock_in: at(d, '09:00'), clock_out: at(d, '17:00'), hours_worked: 8 })))
    as('u-sam'); const v = (await call(earlyMeGet, 'GET')).json as { earned_cents: number; tax_estimate_cents: number }
    expect(v.earned_cents).toBe(35000 + 84000)
    expect(v.tax_estimate_cents).toBe(withholdingCents(35000, 'weekly', true) + withholdingCents(84000, 'weekly', true))
    expect(v.tax_estimate_cents).toBeLessThan(withholdingCents(119000, 'weekly', true))
  })
  it('someone who leaves is flagged to the owner, never recovered automatically', async () => {
    await payEarly(10000)
    Object.assign(rowsOf('staff_members').find(m => m.id === SAM)!, { status: 'terminated', end_date: '2026-12-16' })
    const sam = (await buildPayrollRun('b1', '2026-12-14', '2026-12-20')).find(l => l.staff_member_id === SAM)!
    expect(sam.early_pay).toBeUndefined()
    expect(sam.pay_notes?.[0]).toBe('Sam has left with $100.00 of early pay not yet taken off a pay. Aria has not taken it: agree it with them.')
    expect((await ownerView('b1', NOW)).requests[0].flags[0]).toMatch(/has left with \$100\.00 not yet taken off a pay/)
    expect((await staffView('b1', SAM, NOW))!.available_cents).toBeNull()
  })
  it('a business that uses none of this gets the same pay run as before', async () => {
    const lines = await buildPayrollRun('b1', '2026-12-14', '2026-12-20')
    expect(lines.map(l => [l.gross_pay_cents, l.net_pay_cents, l.wages_cents, l.pay_notes])).toEqual([[35000, 35000 - TAX, undefined, undefined], [35000, 35000 - TAX, undefined, undefined]])
  })
  it('paid leave and a recorded deduction flow through the real builder', async () => {
    Object.assign(rowsOf('staff_members').find(m => m.id === KIT)!, { employment_type: 'full_time', pay_rate_cents: 3000 })
    rowsOf('staff_leave').push({ id: 'lv', business_id: 'b1', staff_id: KIT, leave_type: 'annual', start_date: '2026-12-17', end_date: '2026-12-18', days_taken: 2, status: 'approved' })
    as('u-owner')
    expect((await call(payItemsPut, 'PUT', { staff_member_id: KIT, pay_items: [{ id: 'd1', kind: 'deduction', label: 'Staff meals', cents: 1500, per: 'pay', authorised_on: '2026-12-01', paid_to: 'Sip Cafe' }], super_fund: { name: 'Hostplus', usi: 'HOS0100AU', member_number: '998877' } })).status).toBe(200)
    as('u-kit')
    expect((await call(payItemsPut, 'PUT', { staff_member_id: KIT, pay_items: [] })).status).toBe(403)         // nobody edits their own pay items
    const kit = (await buildPayrollRun('b1', '2026-12-14', '2026-12-20')).find(l => l.staff_member_id === KIT)!
    // TEAM-7 (25 Dec 2026) — the stored leave now also says which leave row and which days it paid, so they are paid once. Hours and dollars are unchanged.
    expect(kit.leave_items).toEqual([{ leave_type: 'annual', hours: 15.2, cents: 45600, leave_id: 'lv', dates: ['2026-12-17', '2026-12-18'] }])   // 2 days × 7.6 h × $30
    expect(kit.deduction_items).toEqual([{ label: 'Staff meals', cents: 1500, paid_to: 'Sip Cafe', id: kit.deduction_items![0].id }])
    // TEAM-8 — the retail award's loading on annual leave (cl. 28.3): 15.2 h x $30 x 17.5% = $79.80.
    expect(kit.leave_loading_items).toMatchObject([{ cents: 7980, hours: 15.2, award: 'retail' }]); expect(kit.gross_pay_cents).toBe(kit.wages_cents! + 45600 + 7980)
    expect(kit.net_pay_cents).toBe(kit.gross_pay_cents - kit.tax_withheld_cents - 1500)
  })
  it('the owner’s run view checks the pay slips, gives the super date and files, and lodging is inert', async () => {
    const lines = await buildPayrollRun('b1', '2026-12-14', '2026-12-20'), RUN = '00000000-0000-4000-8000-0000000000d2'
    rowsOf('payroll_runs').push({ id: RUN, business_id: 'b1', period_start: '2026-12-14', period_end: '2026-12-20', status: 'approved', approved_at: '2026-12-21T01:00:00Z', stp_lodged_at: null, line_items: lines })
    as('u-owner')
    const v = (await call(runPayslips, 'GET', undefined, { params: { id: RUN } })).json as { missing: string[]; super: { due: { due: string }; no_fund: string[] }; stp: { lodging_connected: boolean } }
    expect(v.missing).toHaveLength(3); expect(v.missing.filter(m => m.includes('super fund'))).toHaveLength(2)   // no super fund for either; TEAM-8: and approved is not paid, so no payment date
    expect(v.missing.filter(m => m.includes('not marked as paid yet'))).toHaveLength(1)
    expect(v.super).toMatchObject({ due: { due: '2027-01-04' }, no_fund: ['Sam Ortiz', 'Kit Lane'] })
    expect(v.stp.lodging_connected).toBe(false)
    const stp = await call(runFiles, 'GET', undefined, { params: { id: RUN } }, 'http://t/x?kind=stp')
    expect(stp.status).toBe(200)
    expect(stp.text).toContain('"tfn_on_file": true')
    expect(stp.text).not.toContain('123456782')                                                                // the number itself never leaves
    expect((await call(runFiles, 'GET', undefined, { params: { id: RUN } }, 'http://t/x?kind=payslips')).status).toBe(400)
    const lodge = await call(runLodge, 'POST', undefined, { params: { id: RUN } })
    expect(lodge).toMatchObject({ status: 409, json: { code: 'not_connected' } })
    expect(rowsOf('payroll_runs').find(r => r.id === RUN)!.stp_lodged_at).toBeNull()
    as('u-sam')
    expect((await call(runFiles, 'GET', undefined, { params: { id: RUN } }, 'http://t/x?kind=stp')).status).toBe(403)
    expect((await call(runPayslips, 'GET', undefined, { params: { id: RUN } })).status).toBe(403)
  })
})
