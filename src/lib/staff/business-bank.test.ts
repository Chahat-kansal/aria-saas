import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-7 round 2 — the shop's own bank account (bar 29) and paid leave on the pay line (bar 8). Every number here is made up.
 * MUTATION CHECKS (each run, each went red): A1 a manager gets in · A2 no "it's me" asked · A3 the full number sent back · A4 not recorded
 * first · A5 a missing table is a crash · A6 the file does not read the account · A7 the number in the audit record · A8 a database
 * error's own words logged · V1 leave left off the stored line · V2 leave counted as hours worked.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/step-up', async o => ({ ...(await o<typeof import('@/lib/auth/step-up')>()), hasValidStepUp: (r: Request) => r.headers.get('x-test-me') === 'yes' }))

import { reset, rowsOf, state } from './team3-fake-db'
import { GET, PUT } from '@/app/api/staff/payroll/bank-account/route'
import { GET as aba } from '@/app/api/staff/payroll/aba/route'
import { POST as makeRun } from '@/app/api/staff/payroll/route'
import { POST as approveRun } from '@/app/api/staff/payroll/approve/route'
import { leaveLines } from './payroll-lines'

const KIT = '00000000-0000-4000-8000-0000000000a2', FULL = '123456789'
const typed = { bsb: '999-001', account_number: FULL, account_name: 'Made Up Shop', bank_code: 'nab', apca_user_id: '301500' }
const call = async (h: unknown, method: string, body?: unknown, headers: Record<string, string> = {}, url = 'http://t/x') => {
  const r = await (h as (q: Request) => Promise<Response>)(new Request(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })), text = await r.text()
  return { status: r.status, text, json: (() => { try { return JSON.parse(text) } catch { return {} } })() }
}
const put = (body: unknown = typed, me = 'yes') => call(PUT, 'PUT', body, { 'x-test-me': me })
const stored = () => rowsOf('business_bank_details')
let logged: string[]
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-21T01:00:00Z'))
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Made Up Shop', abn: '1', industry: 'liquor store', business_state: 'VIC', timezone: 'Australia/Melbourne' }],
    staff_members: [{ id: KIT, business_id: 'b1', user_id: 'u-kit', portal_enabled: true, first_name: 'Kit', last_name: 'Lane', position: 'x', status: 'active', end_date: null, employment_type: 'full_time', pay_type: 'hourly', pay_rate_cents: 3000, pay_frequency: 'weekly', tax_free_threshold: true, superannuation_rate: 12, custom_fields: { hr: { permissions: ['run_pay'] } }, ytd_gross_cents: 0, ytd_tax_cents: 0, ytd_super_cents: 0, bank_bsb: '999002', bank_account_number: '55555555', bank_account_name: 'K Lane' }],
    staff_leave: [{ id: 'lv', business_id: 'b1', staff_id: KIT, staff_name: 'Kit Lane', leave_type: 'annual', status: 'approved', start_date: '2026-12-17', end_date: '2026-12-18', days_taken: 2, created_at: '2026-12-01T00:00:00Z' }],
  })
  logged = []
  for (const k of ['error', 'warn', 'log'] as const) vi.spyOn(console, k).mockImplementation((...a: unknown[]) => { logged.push(a.map(x => (x instanceof Error ? x.message : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')) })
})

describe('the shop’s own bank account', () => {
  it('only the owner: a manager who may run pay, and someone signed out, can neither read nor change it', async () => {
    for (const [who, status] of [['u-kit', 403], [null, 401]] as const) {
      state.user = who ? { id: who } : null
      expect((await call(GET, 'GET')).status).toBe(status)
      expect((await put()).status).toBe(status)
    }
    expect(stored()).toEqual([])
  })
  it('asks the owner to confirm it is them before any change', async () => {
    expect(await put(typed, 'no')).toMatchObject({ status: 428, json: { error: 'step_up_required' } })
    expect(stored()).toEqual([])
  })
  it('saves it tidied, records who and when, and never sends, logs or records the number', async () => {
    const r = await put(); expect(r.status).toBe(200)
    expect(stored()).toMatchObject([{ business_id: 'b1', bsb: '999001', account_number: FULL, bank_code: 'NAB', apca_user_id: '301500', updated_by: 'u-owner' }])
    expect(rowsOf('audit_logs')).toHaveLength(1)
    expect(rowsOf('audit_logs')[0]).toMatchObject({ action: 'settings.business_bank_changed', user_id: 'u-owner' })
    for (const x of [r.text, (await call(GET, 'GET')).text, JSON.stringify(rowsOf('audit_logs')), logged.join('\n')]) expect(x).not.toContain(FULL)
    await put({ ...typed, bsb: '999003' }); expect(stored()).toHaveLength(1)
  })
  it('is not saved if it cannot be recorded; and a database error is said without its own words', async () => {
    state.fail = t => (t === 'audit_logs' ? 'no' : null)
    expect((await put()).json.error).toMatch(/could not be recorded, so it was not saved/); expect(stored()).toEqual([])
    state.fail = (t, op) => (t === 'business_bank_details' && op === 'upsert' ? `Failing row contains (b1, ${FULL})` : null)
    const r = await put(); expect(r.status).toBe(500)
    expect(r.text + logged.join('\n')).not.toContain(FULL)
  })
  it('refuses what a bank could not use, in words with no number in them', async () => {
    for (const [bad, why] of [[{ bsb: '12345' }, /BSB must be 6 digits/], [{ account_number: '1234567890' }, /1 to 9 digits/], [{ account_number: '000' }, /1 to 9 digits/], [{ account_name: ' ' }, /name on the account/], [{ bank_code: 'NA' }, /3 letters/], [{ apca_user_id: '1' }, /6 digits/]] as const) {
      const r = await put({ ...typed, ...bad }); expect(r.status).toBe(400); expect(r.json.error).toMatch(why)
    }
    expect(stored()).toEqual([])
  })
  it('before the table is applied: says it is not switched on, saves nothing, and the bank file still refuses', async () => {
    state.fail = t => (t === 'business_bank_details' ? 'relation "public.business_bank_details" does not exist' : null)
    expect((await call(GET, 'GET')).json).toMatchObject({ ready: false, bank: null, why: expect.stringMatching(/not switched on yet/) })
    expect(await put()).toMatchObject({ status: 409, json: { error: expect.stringMatching(/not switched on yet/) } })
    expect(rowsOf('audit_logs')).toEqual([])
  })
  it('once it is there, an approved pay run makes a bank file with it; before that the file refuses', async () => {
    const id = (await call(makeRun, 'POST', { period_start: '2026-12-14', period_end: '2026-12-20' })).json.run_id
    expect((await call(approveRun, 'POST', { run_id: id })).status).toBe(200)
    const file = () => call(aba, 'GET', undefined, {}, 'http://t/x?run_id=' + id)
    expect(await file()).toMatchObject({ status: 409, text: expect.stringMatching(/isn't recorded/) })
    await put()
    const f = await file(), recs = f.text.split('\r\n').filter(Boolean)
    expect(f.status).toBe(200)
    expect(recs.map(r => r.length)).toEqual([120, 120, 120])
    expect(recs[1].slice(80, 96)).toBe('999-001' + FULL)
    expect(logged.join('\n')).not.toContain(FULL)
  })
})

describe('paid leave on the pay line (bar 8)', () => {
  it('is its own type with hours, rate and dollars, beside 0 hours worked, and the lines add up to the gross', async () => {
    const id = (await call(makeRun, 'POST', { period_start: '2026-12-14', period_end: '2026-12-20' })).json.run_id
    const line = rowsOf('payroll_line_items').find(l => l.payroll_run_id === id)!
    // TEAM-8 — a bottle shop is under the retail award, whose cl. 28.3 adds a loading to annual leave: 15.2 h x $30 x 17.5% = $79.80, on its own line.
    expect(line).toMatchObject({ staff_member_id: KIT, hours_worked: 0, gross_pay_cents: 45600 + 7980 })
    expect((line.pay_lines as unknown[])[1]).toMatchObject({ type: 'leave_loading', label: 'Annual leave loading', hours: 15.2, cents: 7980 }); expect(line.pay_lines).toHaveLength(2)
    expect((line.pay_lines as unknown[]).slice(0, 1)).toEqual([{ type: 'leave', label: 'Annual leave', hours: 15.2, rate_cents: 3000, cents: 45600, reason: 'Annual leave for 17/12 to 18/12, paid at the base rate. It is not in the hours worked.' }])
    // Paid once: a second run over the same days has none of it.
    expect((await call(makeRun, 'POST', { period_start: '2026-12-14', period_end: '2026-12-20' })).status).toBe(422)
  })
  it('nothing is said for leave that was not paid', () => { expect(leaveLines([{ leave_type: 'annual', hours: 0, cents: 0 }])).toEqual([]); expect(leaveLines(undefined)).toEqual([]) })
})
