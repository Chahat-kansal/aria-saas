import { describe, it, expect, vi } from 'vitest'

// FIX-MONEY-1 P4 — (a) the UI writes staff_members.bank_account_number but payroll read only
// bank_account; (b) generateABA defaulted the business account to 000-000 / 000000000.
//
// MUTATION CHECKS: make staffAccountNumber read only `bank_account` → the build test goes red;
// restore the '000-000' default in generateABA → the refusal tests go red.

const h = vi.hoisted(() => ({
  member: {
    id: 'sam', first_name: 'Sam', last_name: 'Lee', position: 'Barista', employment_type: 'casual', pay_frequency: 'weekly',
    superannuation_rate: 11.5, pay_rate_cents: 2500, tax_free_threshold: true, ytd_gross_cents: 0,
    bank_bsb: '063-000', bank_account: null as string | null, bank_account_number: '12345678' as string | null, bank_account_name: 'S LEE',
  },
}))
vi.mock('@/lib/supabase-admin', () => {
  const from = (table: string) => {
    const q: Record<string, unknown> = {}
    // TEAM-3 (23 Dec 2026) — 'limit' added to this stand-in: buildPayrollRun now also reads the early-pay document through the
    // shared loadDoc (lib/inbox/store.ts), which ends .limit(1).maybeSingle(). No assertion in this file changed.
    for (const k of ['select', 'eq', 'gte', 'lte', 'in', 'is', 'limit', 'order', 'range']) q[k] = () => q
    q.maybeSingle = async () => ({ data: table === 'businesses' ? { industry: 'cafe', business_state: 'VIC', timezone: 'Australia/Melbourne' } : null, error: null })
    q.then = (resolve: (v: unknown) => unknown) => {
      if (table === 'pos_timesheets') return resolve({ data: [{ id: 't1', staff_member_id: 'sam', staff_name: 'Sam', clock_in: '2027-01-05T22:00:00Z', clock_out: '2027-01-06T06:00:00Z', total_pay_cents: 20000, pay_rate_cents: 2500, hours_worked: 8 }], error: null })
      if (table === 'staff_members') return resolve({ data: [h.member], error: null })
      return resolve({ data: null, error: null })
    }
    return q
  }
  return { supabaseAdmin: { from } }
})

import { abaBusinessAccountProblem, buildPayrollRun, generateABA, staffAccountNumber, type PayrollLineItem } from './payroll'

const line = (over: Partial<PayrollLineItem> = {}): PayrollLineItem => ({
  staff_member_id: 'sam', staff_name: 'Sam Lee', position: 'Barista', employment_type: 'casual', pay_frequency: 'weekly',
  hours_worked: 8, hourly_rate_cents: 2500, gross_pay_cents: 20000, tax_withheld_cents: 0, superannuation_rate: 11.5,
  super_cents: 2300, net_pay_cents: 18000, allowances_cents: 0, timesheet_ids: ['t1'], ytd_gross_cents: 20000,
  bank_bsb: '063-000', bank_account: '12345678', bank_account_name: 'S LEE', tax_free_threshold: true, ...over,
})

describe('staff bank account — both columns read', () => {
  it('prefers bank_account_number (the column the UI writes), falls back to bank_account', () => {
    expect(staffAccountNumber({ bank_account_number: '111', bank_account: '222' })).toBe('111')
    expect(staffAccountNumber({ bank_account_number: '  ', bank_account: '222' })).toBe('222')
    expect(staffAccountNumber({ bank_account_number: null, bank_account: null })).toBeNull()
    expect(staffAccountNumber(null)).toBeNull()
  })
  it('a payroll run carries the account number entered on the staff profile', async () => {
    h.member.bank_account = null
    h.member.bank_account_number = '12345678'
    const [l] = await buildPayrollRun('b1', '2027-01-04', '2027-01-10')
    expect(l.bank_account).toBe('12345678')
  })
})

describe('ABA file — never a fake business account', () => {
  it('refuses when the business BSB/account is not recorded', () => {
    expect(abaBusinessAccountProblem({})).toMatch(/isn't recorded/)
    expect(abaBusinessAccountProblem(null)).toMatch(/isn't recorded/)
    expect(() => generateABA([line()], { name: 'Sip Cafe' }, '2027-01-10')).toThrow(/isn't recorded/)
  })
  it('rejects malformed business details', () => {
    expect(abaBusinessAccountProblem({ bank_bsb: '06300', bank_account: '1234' })).toMatch(/6 digits/)
    expect(abaBusinessAccountProblem({ bank_bsb: '063-000', bank_account: '12345678901' })).toMatch(/1–9 digits/)
  })
  const SHOP = { name: 'Sip Café', bank_bsb: '083-004', bank_account: '987654321', bank_code: 'NAB', bank_apca_user_id: '301500' }
  it('refuses without the bank code or the user ID, and never guesses either', () => {
    expect(abaBusinessAccountProblem({ ...SHOP, bank_code: null })).toMatch(/3-letter code/)
    expect(abaBusinessAccountProblem({ ...SHOP, bank_apca_user_id: null })).toMatch(/6-digit Direct Entry user ID/)
    expect(abaBusinessAccountProblem(SHOP)).toBeNull()
  })
  // TEAM-7 — this test used to expect the shop's BSB and account in the FIRST record. The bank format (NAB Direct Entry guide)
  // has no such field there: positions 2-18 and 24-30 must be blank. They belong in the trace fields of each payment.
  it('every record is 120 characters with each field where the bank reads it', () => {
    const recs = generateABA([line({ staff_name: 'Zoë Lee', bank_account_name: null }), line({ staff_name: 'No Bank', bank_bsb: null }), line({ net_pay_cents: 25 })], SHOP, '2027-01-10').split('\r\n')
    expect(recs.pop()).toBe('')
    expect(recs.map(r => r.length)).toEqual([120, 120, 120, 120])
    const at = (r: string, from: number, to: number) => r.slice(from - 1, to)
    const [h, d, , f] = recs
    expect([at(h, 1, 18), at(h, 19, 20), at(h, 21, 23), at(h, 24, 30), at(h, 31, 56), at(h, 57, 62), at(h, 63, 74), at(h, 75, 80), at(h, 81, 120).trim()])
      .toEqual(['0'.padEnd(18), '01', 'NAB', ' '.repeat(7), 'SIP CAFE'.padEnd(26), '301500', 'PAYROLL'.padEnd(12), '100127', ''])
    expect([at(d, 1, 1), at(d, 2, 8), at(d, 9, 17), at(d, 18, 18), at(d, 19, 20), at(d, 21, 30), at(d, 31, 62), at(d, 63, 80), at(d, 81, 87), at(d, 88, 96), at(d, 97, 112), at(d, 113, 120)])
      .toEqual(['1', '063-000', ' 12345678', ' ', '53', '0000018000', 'ZOE LEE'.padEnd(32), 'PAYROLL'.padEnd(18), '083-004', '987654321', 'SIP CAFE'.padEnd(16), '00000000'])
    expect([at(f, 1, 8), at(f, 21, 30), at(f, 31, 40), at(f, 41, 50), at(f, 75, 80)]).toEqual(['7999-999', '0000018025', '0000018025', '0000000000', '000002'])
  })
  it('names the person whose account number cannot go in the file', () => {
    expect(() => generateABA([line({ bank_account: '1234567890' })], SHOP, '2027-01-10')).toThrow(/Sam Lee/)
    expect(() => generateABA([line({ bank_bsb: '0630' })], SHOP, '2027-01-10')).toThrow(/Sam Lee/)
  })
})
