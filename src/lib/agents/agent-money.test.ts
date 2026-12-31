/**
 * LABOUR-TRUTH-1 — the sibling sweep: no made-up wage or stock cost in the agents that touch staff or stock, on a database that refuses columns
 * that do not exist (read live 24 Dec 2026). Side effects that never worked stay off until someone switches them on.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ sms: [] as string[], prompts: [] as string[] }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/lib/staff/team3-fake-db')).fakeDb }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (_: string, m: string) => { h.sms.push(m); return { ok: true } } }))

import { fakeDb, reset, rowsOf, state } from '@/lib/staff/team3-fake-db'
import { payForSheets } from '@/lib/staff/rates-on-file'
import { BasAgent } from './bas-agent'
import { BaseAgent } from './base-agent'
import { FlashRevenueAgent, discountOk } from './flash-revenue-agent'
import { InventoryFinancingAgent } from './inventory-financing-agent'
import { MenuEngineeringAgent } from './menu-engineering-agent'
import { ReorderAgent } from './reorder-agent'
import { WasteEliminationAgent } from './waste-elimination-agent'

type Any = Record<string, (...a: unknown[]) => Promise<unknown>>
const agent = (C: new (db: never) => unknown) => new C(fakeDb as never) as unknown as Any
const person = (id: string, first: string, cents: number | null) => ({ id, business_id: 'b1', first_name: first, last_name: 'T', status: 'active', pay_rate_cents: cents, hourly_rate: 25 })
const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString()
/** The fake does not join, so an embedded sale's fields sit on the row under the names the filters use. */
const sale = (id: string, days: number, items: Array<[string, number]>) => {
  const s = { id, business_id: 'b1', status: 'completed', total_amount: 100, created_at: ago(days) }
  rowsOf('pos_sales').push(s)
  for (const [p, q] of items) rowsOf('pos_sale_items').push({ id: id + p, sale_id: id, product_id: p, quantity: q, line_total: q * 5, created_at: s.created_at, pos_sales: s, 'pos_sales.created_at': s.created_at, 'pos_sales.status': 'completed', 'pos_sales.business_id': 'b1' })
}
const product = (id: string, price: number, cost: number | null, extra = {}) => ({ id, business_id: 'b1', name: id, price, cost_price: cost, is_active: true, stock_quantity: 1, category_id: null, supplier_id: null, ...extra })
const settings = (type: string, config: object) => rowsOf('agent_settings').push({ business_id: 'b1', agent_type: type, enabled: true, config })

beforeEach(() => {
  h.sms.length = 0; h.prompts.length = 0
  vi.spyOn(console, 'error').mockImplementation(() => {}); vi.stubGlobal('fetch', async () => { throw new Error('no network') })
  const P = BaseAgent.prototype as unknown as Record<string, unknown>
  P.claudeReason = async (o: { user: string }) => { h.prompts.push(o.user); return 'Said.' }
  P.claudeStructured = async (o: { user: string }) => { h.prompts.push(o.user); return null }
  reset({ businesses: [{ id: 'b1', name: 'Test Cafe', industry: 'cafe', phone: '+61400000001', lat: null, lng: null }], staff_members: [person('1', 'Mia', 3000), person('2', 'Cal', null)] })
})

describe('payForSheets', () => {
  it('uses the pay on the sheet, then the rate on it, then the person’s own rate, and never the $25 column default', async () => {
    const at = '2026-12-15T00:00:00Z', r = await payForSheets('b1', [
      { staff_member_id: '2', clock_in: at, hours_worked: 4, total_pay_cents: 9900 }, { staff_member_id: '2', clock_in: at, hours_worked: 4, pay_rate_cents: 2000 },
      { staff_member_id: null, staff_id: '1', clock_in: at, hours_worked: 2 }, { staff_member_id: '2', clock_in: at, hours_worked: 5 }], 'Australia/Melbourne')
    expect(r).toEqual({ cents: [9900, 8000, 6000, null], total: 23900, unknown: 1, unknown_hours: 5 })
  })
})

describe('BAS wages', () => {
  const sheets = () => rowsOf('pos_timesheets').push(...['1', '2'].map(id => ({ id: 't' + id, business_id: 'b1', staff_member_id: id, staff_name: id, clock_in: '2026-11-10T00:00:00Z', hours_worked: 10, staff_members: { id, first_name: id === '1' ? 'Mia' : 'Cal', last_name: 'T' } })))
  const run = () => agent(BasAgent as never).generateBasDraft('b1', new Date('2026-10-01'), new Date('2026-12-31'))
  it('W1 is real pay only, the draft names who is missing, and nobody is given a made-up super amount', async () => {
    sheets(); rowsOf('pos_timesheets').push({ ...rowsOf('pos_timesheets')[1], id: 't3', hours_worked: 2, total_pay_cents: 5000 }); await run()   // Cal: one paid sheet, one nobody can price
    const d = rowsOf('bas_drafts')[0]
    expect(d.w1_total_salary_wages).toBe(350)
    expect((d.reconciliation_gaps as string[])[0]).toBe('Wages leave out 10 hours: no pay rate on file for Cal T. W1, W2 and super are too low until it is added')
    expect((d.reconciliation_gaps as string[]).join()).not.toContain('Super was not recorded')   // Cal's was never tried
    expect(rowsOf('super_obligations')).toEqual([])   // M15: from 1 July 2026 super is owed pay by pay, so the BAS writes no quarterly row
    expect(h.prompts.join()).toContain('incomplete')
  })
  it('a quarter before July 2026 still gets a super row for everybody, not only the first', async () => {
    sheets(); for (const s of rowsOf('pos_timesheets')) s.clock_in = '2026-05-12T00:00:00Z';
    (rowsOf('staff_members')[1] as Record<string, unknown>).pay_rate_cents = 2500; await agent(BasAgent as never).generateBasDraft('b1', new Date('2026-04-01'), new Date('2026-06-30'))
    expect(rowsOf('super_obligations').map(s => s.staff_member_id).sort()).toEqual(['1', '2'])
  })
  it('a quarter before Payday Super keeps the date it had', async () => {
    rowsOf('pos_timesheets').push({ id: 'old', business_id: 'b1', staff_member_id: '1', staff_name: '1', clock_in: '2026-05-12T00:00:00Z', hours_worked: 10, staff_members: { id: '1', first_name: 'Mia', last_name: 'T' } })
    await agent(BasAgent as never).generateBasDraft('b1', new Date('2026-04-01'), new Date('2026-06-30'))
    expect(rowsOf('super_obligations')).toHaveLength(1); expect(rowsOf('super_obligations')[0].payment_due_date).toMatch(/^2026-08-/)
  })
  it('and nobody in it is reported as unsaved', async () => {
    sheets(); (rowsOf('staff_members')[1] as Record<string, unknown>).pay_rate_cents = 2500; await run()
    expect((rowsOf('bas_drafts')[0].reconciliation_gaps as string[]).join()).not.toContain('Super was not recorded')
  })
  it('a failed timesheet read stops the draft instead of reporting no wages', async () => { sheets(); state.fail = t => (t === 'pos_timesheets' ? 'boom' : null); await expect(run()).rejects.toThrow('timesheets could not be read'); expect(rowsOf('bas_drafts')).toEqual([]) })
})

describe('reorder', () => {
  it('says which line has no cost: 40% of the price is not a cost', async () => {
    rowsOf('pos_products').push(product('milk', 5, 2.2), product('beans', 10, 4)); for (let d = 1; d < 20; d++) sale('s' + d, d, [['milk', 5], ['beans', 5]])
    const r = await agent(ReorderAgent as never).run('b1') as { errors: Error[] }
    expect(r.errors).toEqual([])
    const draft = rowsOf('purchase_order_drafts')[0], items = draft.items as Array<{ product_id: string; suggested_qty: number; unit_cost_cents: number | null }>
    expect(items.find(i => i.product_id === 'beans')!.unit_cost_cents).toBeNull()
    expect(draft.total_cost_cents).toBe(items.find(i => i.product_id === 'milk')!.suggested_qty * 220)
    expect(draft.aria_reasoning).toContain('It leaves out beans: no cost on file.')
    expect((rowsOf('agent_decisions')[0].decision_data as { lines: Array<Record<string, unknown>> }).lines.find(l => l.product_id === 'beans')).toMatchObject({ unit_cost: 0, cost_unknown: true })
  })
  it('a failed sales read is an error, not "nothing to order"', async () => { rowsOf('pos_products').push(product('milk', 5, 2.2)); state.fail = t => (t === 'pos_sales' ? 'boom' : null); expect((await agent(ReorderAgent as never).run('b1') as { errors: Error[] }).errors[0].message).toContain('sales read failed') })
})

describe('waste', () => {
  const day = new Date(Date.now() + 86_400_000)
  const seed = (cost: number | null) => { rowsOf('pos_products').push(product('pie', 50, cost, { shelf_life_days: 2 })); for (const w of [1, 2, 3, 4]) sale('w' + w, w * 7 - 1, [['pie', 40]]) }
  const run = () => agent(WasteEliminationAgent as never).run('b1', day) as Promise<{ errors: Error[]; decisions: Array<Record<string, unknown>> }>
  it('saves a prediction the live table accepts, once, and sends and discounts nothing', async () => {
    seed(15); expect((await run()).errors).toEqual([]); await run()
    expect(rowsOf('prep_predictions')).toHaveLength(1); expect(Number(rowsOf('prep_predictions')[0].predicted_units)).toBeGreaterThan(30)
    expect(h.sms).toEqual([]); expect(rowsOf('pos_promotions')).toEqual([])
    expect(h.prompts[0]).toContain('The weather is not known')
  })
  it('puts no dollar figure on something with no cost on file', async () => { seed(null); expect((await run()).decisions).toEqual([]) })
  it('texts and discounts only once switched on, in columns the till table has', async () => {
    seed(15); settings('waste_elimination', { send_texts: true, auto_discounts: true }); expect((await run()).errors).toEqual([])
    expect(h.sms).toHaveLength(1); expect(rowsOf('pos_promotions')[0]).toMatchObject({ discount_percent: 20, applies_to: 'product', product_ids: ['pie'] })
  })
  it('end of day records what sold and makes up no waste', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date())
    rowsOf('prep_predictions').push({ id: 'p1', business_id: 'b1', product_id: 'pie', prediction_date: today, predicted_units: 12 }); sale('x', -0.0001, [['pie', 10]])
    await agent(WasteEliminationAgent as never).runEndOfDay('b1')
    expect(rowsOf('prep_predictions')[0]).toMatchObject({ actual_units_sold: 10, prediction_error_pct: 20 }); expect(rowsOf('prep_predictions')[0].actual_waste_value).toBeUndefined(); expect(rowsOf('waste_log')).toEqual([])
  })
})

describe('menu', () => {
  const seed = () => { rowsOf('pos_products').push(product('latte', 5, 1.5), product('soup', 15, 10), product('mystery', 8, null)); for (let d = 1; d < 8; d++) sale('m' + d, d, [['latte', 10], ['mystery', 10]]) }
  const run = () => agent(MenuEngineeringAgent as never).run('b1') as Promise<{ errors: Error[] }>
  it('scores the menu, claims no margin without a cost, and leaves the till alone', async () => {
    seed(); const before = JSON.stringify(rowsOf('pos_products')); expect((await run()).errors).toEqual([])
    const s = rowsOf('product_performance_scores'); expect(s).toHaveLength(3)
    expect(s.find(x => x.product_id === 'mystery')).toMatchObject({ margin_pct: null, margin_dollars_per_unit: null, performance_tier: 'normal' })
    expect(s.find(x => x.product_id === 'latte')).toMatchObject({ margin_pct: 70 })
    expect(JSON.stringify(rowsOf('pos_products'))).toBe(before); expect(rowsOf('pos_promotions')).toEqual([]); expect(rowsOf('menu_engineering_actions')).toEqual([])
    expect((rowsOf('agent_decisions')[0].decision_data as { no_cost_on_file: string[]; description: string })).toMatchObject({ no_cost_on_file: ['mystery'], changes_applied: false })
  })
  it('makes its changes once switched on', async () => { seed(); settings('menu_engineering', { apply_menu_changes: true }); expect((await run()).errors).toEqual([]); expect(rowsOf('pos_products').every(p => Number(p.grid_position) > 0)).toBe(true); expect(rowsOf('menu_engineering_actions').length).toBeGreaterThan(0) })
  it('a failed sales read scores nothing', async () => { seed(); state.fail = t => (t === 'pos_sales' ? 'boom' : null); expect((await run()).errors[0].message).toContain('sales could not be read'); expect(rowsOf('product_performance_scores')).toEqual([]) })
})

describe('flash revenue', () => {
  const on = (id: string) => rowsOf('pos_timesheets').push({ id: 'o' + id, business_id: 'b1', staff_member_id: id, clock_in: new Date(Date.now() - 4 * 3_600_000).toISOString(), clock_out: null, status: 'active' })
  const check = () => agent(FlashRevenueAgent as never).checkLabourOverallocation('b1', 45) as Promise<{ data: Record<string, number> } | null>
  it('prices each person at their own rate, and says nothing when one is unknown', async () => {
    rowsOf('pos_sales').push({ id: 'n', business_id: 'b1', status: 'completed', total_amount: 100, created_at: new Date().toISOString() }); on('1')
    expect((await check())!.data).toMatchObject({ active_staff_cost: 120, labour_pct: 120 })
    on('2'); expect(await check()).toBeNull()
  })
  it('makes a promotion only with a discount somebody chose', async () => {
    const make = (discount_pct: number | null) => agent(FlashRevenueAgent as never).executeLoyaltyOffer({ discount_pct }, 'b1', new Date(), {})
    expect(await make(null)).toBe(0); expect(rowsOf('pos_promotions')).toEqual([])
    expect(await make(15)).toBe(1); expect(rowsOf('pos_promotions')[0]).toMatchObject({ discount_percent: 15, min_spend: 20, applies_to: 'all' })
    expect([0, 100, null].map(d => discountOk({ discount_pct: d }))).toEqual([false, false, false])
  })
  it('marks nothing down below a cost it does not know', async () => {
    rowsOf('pos_products').push(product('milk', 5, null)); const data: Record<string, unknown> = {}
    expect(await agent(FlashRevenueAgent as never).executeMarkdownExpiry({ discount_pct: 20, product_ids: null }, 'b1', new Date(), data, [{ id: 'milk', name: 'milk', price: 5, cost: null }])).toBe(0)
    expect(rowsOf('pos_products')[0].price).toBe(5); expect(data).toMatchObject({ no_cost_on_file: ['milk'], marked_down_products: [] })
  })
})

describe('cash flow', () => {
  it('counts wages by the person who worked, and the hours it cannot price', async () => {
    rowsOf('pos_timesheets').push({ id: 'a', business_id: 'b1', staff_member_id: '1', clock_in: ago(5), hours_worked: 13 }, { id: 'b', business_id: 'b1', staff_member_id: '2', clock_in: ago(5), hours_worked: 6 })
    expect(await agent(InventoryFinancingAgent as never).predictOutflows('b1')).toMatchObject({ weeklyPayroll: 30, unpaidHours: 6 })
  })
  it('names stock with no cost instead of dropping it', async () => {
    rowsOf('pos_products').push(product('milk', 5, 2.2), product('beans', 10, 4)); for (let d = 1; d < 20; d++) sale('c' + d, d, [['milk', 5], ['beans', 5]])
    const r = await agent(InventoryFinancingAgent as never).predictReorderEvents('b1') as unknown as { byWeek: Map<number, Array<{ product_id: string }>>; noCost: string[] }
    expect(r.noCost).toEqual(['beans']); expect([...r.byWeek.values()].flat().map(e => e.product_id)).toEqual(['milk'])
  })
  it('puts what was left out into the advice itself', async () => {
    rowsOf('pos_timesheets').push({ id: 'b', business_id: 'b1', staff_member_id: '2', clock_in: ago(5), hours_worked: 6 }); await agent(InventoryFinancingAgent as never).run('b1')
    expect(rowsOf('agent_decisions')[0].reasoning).toContain('it leaves out 6 hours of work with no pay rate on file')
  })
})
