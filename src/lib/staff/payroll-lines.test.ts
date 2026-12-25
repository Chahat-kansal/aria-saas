import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-7 (bar 24) — the pay split by type on a real pay run: built by the real builder against the fake database that
 * refuses what production refuses, read back through the real routes and the pay slip.
 *
 * ENGINE SELF-CONSISTENCY ONLY. Every expected dollar figure here is read back from the pay run itself (the lines must add
 * up to the wages the run pays). None is a Fair Work figure, and none proves the award rates are right.
 *
 * MUTATION CHECKS (each run, each went red; counts in the TEAM-7 money report):
 *   P1 payroll.ts: do not collect a shift's lines (`shiftLines.push` dropped)             → "every person's lines add up…"
 *   P2 payroll-lines.ts: no line for what the timesheets recorded above the engine        → "when the timesheets recorded more…"
 *   P3 payroll-lines.ts: merge lines of different rates into one                          → "the same type at the same rate is one line…"
 *   P4 payslip.ts: pay_lines left off the pay slip                                         → "the pay slip carries the same lines…"
 *   P5 run route: a manager is sent the bank details                                      → "the list is light…"
 *   P6 payroll.ts: junior words not passed to the engine                                  → "a junior's lines say so…"
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))

import { reset, rowsOf, state } from './team3-fake-db'
import { buildPayrollRun, type PayrollLineItem } from './payroll'
import { mergePayLines, payLineWords, RUN_PAY_LINE_LABEL } from './payroll-lines'
import { priceShiftPay, type PayLine } from './award-pay'
import { loadLeaveBalances } from './leave-balance'
import { buildPayslip } from './payslip'
import { GET as listRuns, POST as makeRun } from '@/app/api/staff/payroll/route'
import { GET as oneRun } from '@/app/api/staff/payroll/run/route'
import { GET as runPayslips } from '@/app/api/staff/payroll/[id]/payslips/route'

type H = (req: Request, ctx?: unknown) => Promise<Response>
const call = async (h: unknown, method: string, body?: unknown, ctx?: unknown) => {
  const res = await (h as H)(new Request('http://t/x', { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), ctx)
  return { status: res.status, json: await res.json() as Record<string, unknown> }
}
const WEEK = { period_start: '2026-12-07', period_end: '2026-12-13' }
// Melbourne is UTC+11 in December.
const at = (day: number, hhmm: string) => new Date(Date.UTC(2026, 11, day, Number(hhmm.slice(0, 2)) - 11, Number(hhmm.slice(3)))).toISOString()
const SAM = '00000000-0000-4000-8000-0000000000a1', KIT = '00000000-0000-4000-8000-0000000000a2', JO = '00000000-0000-4000-8000-0000000000a3'
const sheet = (id: string, who: string, name: string, d: number, from: string, to: string, hours: number, rate: number, total = Math.round(hours * rate)) =>
  ({ id, business_id: 'b1', staff_member_id: who, staff_name: name, clock_in: at(d, from), clock_out: at(d, to), break_minutes: 0, break_type: 'unpaid', hours_worked: hours, pay_rate_cents: rate, total_pay_cents: total, approved: true, status: 'approved', allowances: [] })
const person = (id: string, first: string, last: string, over: Record<string, unknown> = {}) => ({ id, business_id: 'b1', user_id: null, first_name: first, last_name: last, position: 'Barista', status: 'active', end_date: null, employment_type: 'casual', pay_type: 'hourly', pay_rate_cents: 3500, pay_frequency: 'weekly', tax_free_threshold: true, superannuation_rate: 12, custom_fields: {}, ytd_gross_cents: 0, ytd_tax_cents: 0, ytd_super_cents: 0, ...over })
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const wagesOf = (l: PayrollLineItem) => l.wages_cents ?? l.gross_pay_cents

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-14T01:00:00Z'))
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Sip Cafe', abn: '12 345 678 901', industry: 'liquor store', business_state: 'VIC', timezone: 'Australia/Melbourne' }],
    staff_members: [
      person(SAM, 'Sam', 'Ortiz'),
      person(KIT, 'Kit', 'Lane', { employment_type: 'full_time', pay_rate_cents: 3000, custom_fields: { hr: { pay_items: [{ id: 'a1', kind: 'allowance', label: 'Laundry', cents: 500, per: 'pay', super: true }] } } }),
    ],
    pos_timesheets: [
      sheet('s1', SAM, 'Sam Ortiz', 8, '09:00', '17:00', 8, 3500),      // Tuesday day
      sheet('s2', SAM, 'Sam Ortiz', 9, '15:00', '21:00', 6, 3500),      // Wednesday into the evening
      sheet('s3', SAM, 'Sam Ortiz', 12, '09:00', '15:00', 6, 3500),     // Saturday
      sheet('s4', SAM, 'Sam Ortiz', 13, '10:00', '16:00', 6, 3500),     // Sunday
      sheet('k1', KIT, 'Kit Lane', 7, '07:00', '18:00', 11, 3000),      // Monday, 3 hours past 8
      sheet('k2', KIT, 'Kit Lane', 8, '09:00', '17:00', 8, 3000),
      sheet('k3', KIT, 'Kit Lane', 10, '09:00', '17:00', 8, 3000),
    ],
  })
})

describe('pay split by type on a pay run (engine self-consistency, not Fair Work truth)', () => {
  it('every person\u2019s lines add up to the wages the run pays for their hours, to the cent', async () => {
    const lines = await buildPayrollRun('b1', WEEK.period_start, WEEK.period_end)
    expect(lines).toHaveLength(2)
    for (const l of lines) {
      expect(l.pay_lines!.length).toBeGreaterThan(0)
      expect(sum(l.pay_lines!.map(p => p.cents))).toBe(wagesOf(l))
      expect(sum(l.pay_lines!.filter(p => p.type !== 'missed_meal').map(p => p.hours))).toBeCloseTo(l.hours_worked, 1)
    }
    // Kit has an allowance, so gross is more than the wages: the lines are the wages only.
    const kit = lines.find(l => l.staff_member_id === KIT)!
    expect(kit.gross_pay_cents).toBe(kit.wages_cents! + 500)
    expect(sum(kit.pay_lines!.map(p => p.cents))).toBe(kit.wages_cents)
  })

  it('the same type at the same rate is one line across shifts; each type is named', async () => {
    const lines = await buildPayrollRun('b1', WEEK.period_start, WEEK.period_end)
    const sam = lines.find(l => l.staff_member_id === SAM)!, kit = lines.find(l => l.staff_member_id === KIT)!
    expect(sam.pay_lines!.map(p => [p.type, p.label, p.hours, p.shifts])).toEqual([
      ['ordinary', 'Ordinary hours', 11, 2], ['evening', 'Evening', 3, 1], ['saturday', 'Saturday', 6, 1], ['sunday', 'Sunday', 6, 1],
    ])
    expect(kit.pay_lines!.map(p => [p.type, p.hours, p.shifts])).toEqual([['ordinary', 24, 3], ['overtime', 3, 1]])
    expect(kit.pay_lines![1].reason).toMatch(/^Overtime on a weekday \(past 8 hours in the shift\), at the rate for the first 3 hours of overtime/)
    expect(sam.pay_lines!.every(p => p.employment === 'casual' && p.casual_loading_cents != null)).toBe(true)
    expect(kit.pay_lines!.every(p => p.employment === 'ft_pt' && p.casual_loading_cents == null)).toBe(true)
  })

  it('when the timesheets recorded more than the engine works out, the difference is its own line and says so', async () => {
    rowsOf('pos_timesheets').find(t => t.id === 'k2')!.total_pay_cents = 99000   // far above 8 h at any rate here
    const kit = (await buildPayrollRun('b1', WEEK.period_start, WEEK.period_end)).find(l => l.staff_member_id === KIT)!
    const more = kit.pay_lines!.find(p => p.type === 'timesheet_higher')!
    expect(more).toMatchObject({ label: RUN_PAY_LINE_LABEL.timesheet_higher, hours: 0, multiplier: null })
    expect(more.reason).toMatch(/more for these hours than the award working above comes to\. The higher figure is paid/)
    expect(sum(kit.pay_lines!.map(p => p.cents))).toBe(kit.wages_cents)
    expect(payLineWords(more)).toBe('')
  })

  it('a junior\u2019s lines say so, in the words the award rules wrote', async () => {
    // General Retail: a 17-year-old on Level 1. The percentage and the clause come from award-rules.ts, not from this test.
    rowsOf('staff_members').push(person(JO, 'Jo', 'Reed', { date_of_birth: '2009-06-01', award_classification: 'Level 1', pay_rate_cents: 1500 }))
    rowsOf('pos_timesheets').push(sheet('j1', JO, 'Jo Reed', 8, '09:00', '13:00', 4, 1500))
    const jo = (await buildPayrollRun('b1', WEEK.period_start, WEEK.period_end)).find(l => l.staff_member_id === JO)!
    expect(jo.pay_lines![0].junior).toBe(true)
    expect(jo.pay_lines![0].reason).toMatch(/The award minimum used for this person is a junior rate\. Junior rate: \d+% of .+ at age 17/)
    expect(sum(jo.pay_lines!.map(p => p.cents))).toBe(wagesOf(jo))
    // Nobody else is called a junior.
    const sam = (await buildPayrollRun('b1', WEEK.period_start, WEEK.period_end)).find(l => l.staff_member_id === SAM)!
    expect(sam.pay_lines!.some(p => p.junior)).toBe(false)
  })

  it('the pay slip carries the same lines, and they add up to its ordinary pay plus penalties', async () => {
    const made = await call(makeRun, 'POST', WEEK)
    expect(made.status).toBe(201)
    const slips = (await call(runPayslips, 'GET', undefined, { params: { id: made.json.run_id } })).json.payslips as Array<{ employee: string; ordinary: { cents: number }; penalties_cents: number; pay_lines: Array<{ label: string; detail: string; cents: number; reason: string }> }>
    const sam = slips.find(s => s.employee === 'Sam Ortiz')!
    expect(sam.pay_lines.map(p => [p.label, p.detail])).toEqual([['Ordinary hours', '11 h at $35.00'], ['Evening', expect.stringMatching(/^3 h at \$\d+\.\d\d$/)], ['Saturday', expect.stringMatching(/^6 h at /)], ['Sunday', expect.stringMatching(/^6 h at /)]])
    for (const s of slips) expect(sum(s.pay_lines.map(p => p.cents))).toBe(s.ordinary.cents + s.penalties_cents)
    // A line saved before the split has none, and the slip is otherwise the same.
    const old = buildPayslip({ id: 'r', period_start: '2026-12-07', period_end: '2026-12-13', status: 'draft', paid_on: null }, { staff_member_id: null, staff_name: 'Old', position: 'x', employment_type: 'casual', pay_frequency: 'weekly', hours_worked: 2, hourly_rate_cents: 3000, gross_pay_cents: 6000, tax_withheld_cents: 0, superannuation_rate: 12, super_cents: 720, net_pay_cents: 6000, allowances_cents: 0, timesheet_ids: [], ytd_gross_cents: 6000, bank_bsb: null, bank_account: null, bank_account_name: null, tax_free_threshold: true }, { name: 'Sip', abn: '1' }, null)
    expect(old.pay_lines).toEqual([])
  })

  it('the pay slips come with the leave each person has left, the same figure as their phone', async () => {
    rowsOf('staff_leave_balances').push({ id: 'lb1', business_id: 'b1', staff_member_id: KIT, year: 2026, leave_type: 'annual', opening_balance_days: 10, accrued_days: 0, taken_days: 0, adjusted_days: 0, created_at: '2026-11-30T00:00:00Z', updated_at: null })
    const made = await call(makeRun, 'POST', WEEK)
    const phone = (await loadLeaveBalances('b1', KIT)).find(b => b.leave_type === 'annual')!
    expect(phone.remaining_days).toBeGreaterThan(10)
    const got = await call(runPayslips, 'GET', undefined, { params: { id: made.json.run_id } })
    expect(got.json.leave_balances).toEqual([{ staff_member_id: KIT, leave_type: 'annual', days: phone.remaining_days }])
  })

  it('the list is light; an opened run sends its lines; a manager is not sent bank details', async () => {
    Object.assign(rowsOf('staff_members').find(m => m.id === SAM)!, { bank_bsb: '063000', bank_account_number: '12345678' })
    const made = await call(makeRun, 'POST', WEEK)
    const list = (await call(listRuns, 'GET')).json.runs as Array<Record<string, unknown>>
    expect(list).toHaveLength(1)
    expect(Number(list[0].total_net_estimate_cents)).toBeGreaterThan(0)
    // 35 people over 24 runs made the pay page slow to open, so the lines come with the run that is opened.
    // (The fake database hands back whole rows whatever is selected, so what the list asks for is read from the route itself.)
    const { readFileSync } = await import('node:fs')
    const asked = /\.select\('([^']+)'\)/.exec(readFileSync('src/app/api/staff/payroll/route.ts', 'utf8'))![1]
    expect(asked).toContain('total_net_estimate_cents')
    expect(asked).not.toContain('line_items')
    const open = async () => { const r = await (oneRun as unknown as (q: Request) => Promise<Response>)(new Request(`http://t/x?id=${made.json.run_id}`)); return { status: r.status, sam: ((await r.json()).run.line_items as Array<Record<string, unknown>>).find(l => l.staff_member_id === SAM)! } }
    expect((await open()).sam).toMatchObject({ bank_account: '12345678', gross_pay_cents: expect.any(Number) })
    // Kit is a manager the owner has let run pay.
    Object.assign(rowsOf('staff_members').find(m => m.id === KIT)!, { user_id: 'u-kit', portal_enabled: true, custom_fields: { hr: { permissions: ['run_pay'] } } })
    state.user = { id: 'u-kit' }
    expect((await call(listRuns, 'GET')).status).toBe(200)
    const mgr = await open()
    expect(mgr.status).toBe(200)
    expect(mgr.sam).toMatchObject({ bank_account: null, bank_bsb: null, bank_account_name: null, gross_pay_cents: expect.any(Number) })
  })
})

describe('what is actually drawn on the pay slip', () => {
  it('the rendered slip shows the split under its own heading, in words, with nothing broken', async () => {
    const made = await call(makeRun, 'POST', WEEK)
    const slips = (await call(runPayslips, 'GET', undefined, { params: { id: made.json.run_id } })).json.payslips as Array<{ employee: string; gross_cents: number; pay_lines: Array<{ cents: number }> }>
    const p = slips.find(x => x.employee === 'Sam Ortiz')!
    // The same harness as print-payslip.test.ts: the real component, bundled and rendered to HTML.
    const { build } = await import('esbuild'), path = await import('node:path'), { createRequire } = await import('node:module')
    const out = await build({ entryPoints: [path.resolve('src/components/staff/PayslipBody.tsx')], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime'], alias: { '@': path.resolve('src') } })
    const m = { exports: {} as Record<string, never> }; new Function('require', 'module', 'exports', out.outputFiles[0].text)(createRequire(path.resolve('package.json')), m, m.exports)
    const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server')
    const text = renderToStaticMarkup(createElement(m.exports.default, { p, fundNote: 'none' })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    expect(text).toContain('How the hours were paid')
    expect(text).toContain('Ordinary hours: 11 h at $35.00')
    expect(text).toMatch(/Sunday: 6 h at \$\d+\.\d\d/)
    expect(text).toContain('175% of the minimum rate, which includes the 25% casual loading (General Retail Industry Award 2020).')
    expect(text).toContain('These lines add up to the pay for the hours above. They are not extra pay.')
    expect(text).not.toMatch(/undefined|NaN|null|\[object/)
    // Every split amount is drawn, and gross pay is still drawn once.
    for (const l of p.pay_lines) expect(text).toContain('$' + (l.cents / 100).toFixed(2))
    expect(text.match(/Gross pay \$/g)).toHaveLength(1)
    // A slip with no split draws no heading.
    const bare = renderToStaticMarkup(createElement(m.exports.default, { p: { ...p, pay_lines: [] }, fundNote: 'none' }))
    expect(bare).not.toContain('How the hours were paid')
  })
})

describe('putting shifts together', () => {
  const shift = (start: string, end: string, rate = 3000, emp = 'full_time') => priceShiftPay({ start, end, rateCents: rate, employmentType: emp, awards: ['retail'], state: 'VIC' }).lines
  it('adds hours and cents, keeps different rates apart, and the total is unchanged', () => {
    const a = shift('2026-12-08T09:00', '2026-12-08T17:00'), b = shift('2026-12-09T09:00', '2026-12-09T13:00'), c = shift('2026-12-10T09:00', '2026-12-10T13:00', 3300)
    const out = mergePayLines([a, b, c])
    expect(out.map(l => [l.type, l.hours, l.rate_cents, l.shifts])).toEqual([['ordinary', 12, 3000, 2], ['ordinary', 4, 3300, 1]])
    expect(sum(out.map(l => l.cents))).toBe(sum([a, b, c].flat().map(l => l.cents)))
    expect(mergePayLines([])).toEqual([])
  })
  it('casual loading stays unknown for the line if it is unknown on any shift in it', () => {
    const known = shift('2026-12-08T09:00', '2026-12-08T13:00', 3500, 'casual')
    const unknown: PayLine[] = known.map(l => ({ ...l, casual_loading_cents: null }))
    expect(mergePayLines([known, known])[0].casual_loading_cents).toBe(known[0].casual_loading_cents! * 2)
    expect(mergePayLines([known, unknown])[0].casual_loading_cents).toBeNull()
  })
  it('no extra line when the run pays exactly what the lines come to', () => {
    const a = shift('2026-12-08T09:00', '2026-12-08T17:00')
    expect(mergePayLines([a], sum(a.map(l => l.cents))).some(l => l.type === 'timesheet_higher')).toBe(false)
  })
})
