import { beforeEach, describe, expect, it, vi } from 'vitest'
import { build } from 'esbuild'
import path from 'node:path'
import { createRequire } from 'node:module'
/** TEAM-5 — a pay slip is only ever the pay run's own figures. MUTATION: take the pay slip refusal out of the generate route, and "no model" goes red. */
const model = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: model } } }))
const from = vi.fn(() => { throw new Error('nothing should be read') })
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => from() } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
import { POST } from '@/app/api/documents/generate/route'
import { buildPayslip } from './payslip'
import type { PayrollLineItem } from './payroll'
beforeEach(() => { model.mockClear(); from.mockClear() })
describe('pay slips', () => {
  it.each([['payslip', false], ['payslip', true], ['Pay Slip', false], ['pay_slip', true]])('%s (redesign: %s): no model, no template', async (type, regenerate) => {
    const r = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://t/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type, regenerate, business_id: 'b1', data: { run: {}, lines: [{ gross_pay_cents: 99999999 }] } }) }))
    expect(r.status).toBe(400); expect((await r.json()).error).toContain('pay run itself'); expect(model).not.toHaveBeenCalled(); expect(from).not.toHaveBeenCalled()
  })
  it('the printed slip shows every line of the run, and no figure that is not in it', async () => {
    const line = { staff_member_id: 's1', staff_name: 'Ana Bell', employment_type: 'casual', hours_worked: 20, hourly_rate_cents: 3000, gross_pay_cents: 72500, wages_cents: 66000, allowances_cents: 1500, leave_pay_cents: 5000, allowance_items: [{ label: 'Laundry', cents: 1500 }], leave_items: [{ leave_type: 'annual', hours: 2, cents: 5000 }], deduction_items: [{ label: 'Union fee', cents: 1000, paid_to: 'The union' }], tax_withheld_cents: 8100, super_cents: 8700, superannuation_rate: 12, net_pay_cents: 63400, ytd_gross_cents: 912300 } as unknown as PayrollLineItem
    const p = buildPayslip({ id: 'r1', period_start: '2027-02-01', period_end: '2027-02-07', status: 'approved', paid_on: '2027-02-08' }, line, { name: 'Test Cafe', abn: '12 345' }, 'Good Super')
    const out = await build({ entryPoints: [path.resolve('src/components/staff/PayslipBody.tsx')], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime'], alias: { '@': path.resolve('src') }, logLevel: 'silent' })
    const m = { exports: {} as Record<string, never> }; new Function('require', 'module', 'exports', out.outputFiles[0].text)(createRequire(path.resolve('package.json')), m, m.exports)
    const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server'), text = renderToStaticMarkup(createElement(m.exports.default, { p, fundNote: 'none' })).replace(/<[^>]+>/g, ' ')
    const shown = [...text.matchAll(/\$([\d,]+\.\d\d)/g)].map(x => Math.round(Number(x[1].replace(/,/g, '')) * 100)).sort((a, b) => a - b)
    expect(shown).toEqual([1000, 1500, 3000, 5000, 6000, 8100, 8700, 60000, 63400, 72500, 912300].sort((a, b) => a - b)); expect(text).toContain('Good Super'); expect(text).toContain('paid to The union')
  })
})
