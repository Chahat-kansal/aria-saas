/** M34 — the closing walk: what is asked, what the page says, and each step done once however often it is sent. MUTATION CHECKS: docs/aria/RUN-MS-PRICE.md. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, stock: [] as number[], order: vi.fn() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (t: string) => h.db.client.from(t), auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/staff/team-actor', () => ({ ownerRoute: async () => ({ owner: true }) }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: async (_d: unknown, a: { delta: number }) => { h.stock.push(a.delta); return 0 } }))
vi.mock('@/lib/inventory/unit-cost', () => ({ resolveCostFor: async () => ({ cost: null }), resolveCostBatch: async () => new Map() }))
vi.mock('@/app/api/pos/online-orders/[id]/route', () => ({ PATCH: h.order }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: (...a: unknown[]) => unknown) => (req: Request, c: unknown) => f(req, c, { supabase: h.db.client, businessId: 'b1', userId: 'u' }) }))
import { POST } from '@/app/api/pos/audit-log/route'
import { allAnswered, fresh, newWalk, reportLines, stepsFor, type DayNow, type Walk } from './close-day'
import { readDay } from './close-day-server'

const D = (o: Partial<DayNow> = {}): DayNow => ({ at: 'x', today: '2027-01-10', tomorrow: '2027-01-11', tables: [], parked: [], orders: [], on: [], waste: { count: 0 }, temps: { kept: false, places: [] }, prep: { kept: false, items: [] }, ...o })
const W = (o: Partial<Walk> = {}): Walk => ({ ...newWalk(), ...o })
const states = (d: DayNow | null, w: Walk) => Object.fromEntries(stepsFor(d, w).map(s => [s.key, s.state]))
describe('the steps', () => {
  it('a quiet shop answers two things; fridges and prep are asked only of a shop that keeps them', () => {
    expect(states(D(), W())).toEqual({ drawer: 'todo', tables: 'clear', orders: 'clear', clock: 'clear', waste: 'todo' })
    expect(Object.keys(states(D({ temps: { kept: true, places: [] }, prep: { kept: true, items: [] } }), W()))).toEqual(['drawer', 'tables', 'orders', 'clock', 'waste', 'temps', 'prep'])
  })
  it('a list that could not be read is never "nothing left": somebody has to say they looked', () => {
    expect(states(D({ on: null }), W()).clock).toBe('todo'); expect(states(null, W()).tables).toBe('todo'); expect(states(D({ on: null }), W({ done: ['clock'] })).clock).toBe('done')
    expect(reportLines(D({ on: null }), W({ done: ['clock'] }), 200).find(l => l.title.startsWith('People'))).toMatchObject({ look: true, text: expect.stringContaining('could not read') })
  })
  it('"done" does not hold while something is still there, and the drawer needs a count', () => {
    const d = D({ on: [{ id: 't1', name: 'Mia', since: 'x' }] }); expect(states(d, W({ done: ['clock', 'drawer'] }))).toMatchObject({ clock: 'todo', drawer: 'todo' })
    expect(states(d, W({ handled: ['t1'] })).clock).toBe('clear'); expect(allAnswered(stepsFor(D(), W({ counted: 0, done: ['drawer', 'waste'] })))).toBe(true)
  })
  it('a list from yesterday says nothing about tonight', () => { expect(fresh(D(), '2027-01-10')).not.toBeNull(); expect(fresh(D(), '2027-01-11')).toBeNull() })
  it('the page names what was left, why, and a fridge over its limit', () => {
    const l = reportLines(D({ tables: [{ id: 'a', label: 'Table 4', left: 31.5 }], temps: { kept: true, places: [{ name: 'Milk fridge', limit: 5, today: false }] } }), W({ counted: 412.5, done: ['drawer', 'temps'], skipped: { tables: 'They pay tomorrow', waste: 'No time' }, temps: [{ place: 'Milk fridge', reading: 9, limit: 5 }], clocked: ['Mia'] }), 200)
    const t = (s: string) => l.find(x => x.title.startsWith(s))!
    expect(t('Count').text).toBe('A$412.50 counted, with the A$200.00 float.'); expect(t('Open')).toEqual({ title: 'Open tables and parked bills', text: 'Skipped: They pay tomorrow. Still open: Table 4 A$31.50.', look: true })
    expect(t('Fridge')).toMatchObject({ look: true, text: 'Milk fridge 9°C, above its 5°C limit.' }); expect(t('People').text).toBe('Clocked out at closing: Mia. Nobody is still clocked in.'); expect(t('Waste').look).toBe(true)
  })
})

const T = () => h.db.tables, R = (n: number) => `${n}1111111-1111-4111-8111-111111111111`
const send = async (entry: string, ref: string, act: unknown, late = false, at = '2027-01-10T11:00:00.000Z') => { const r = await (POST as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://x/api/pos/audit-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entry, ref, at, reason: 'x', metadata: { act, label: 'x', session_id: 's1', ...(late ? { late: true } : {}) } }) }), {}); return { status: r.status, d: await r.json() } }
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2027-01-10T12:00:00Z'), toFake: ['Date'] }); h.stock = []; h.order.mockReset().mockImplementation(async () => Response.json({ ok: true }))
  h.db = memoryDb({ businesses: [{ id: 'b1', industry: 'cafe', enterprise_policies: {} }], pos_audit_log: [], pos_products: [{ id: 'p', business_id: 'b1', name: 'Muffin' }], pos_waste_log: [], pos_outlet_inventory: [], pos_stock_adjustments: [], inventory_review_queue: [], pos_temperature_logs: [], pos_production_plans: [],
    pos_timesheets: [{ id: 't1', business_id: 'b1', staff_name: 'Mia', clock_in: '2027-01-10T02:00:00.000Z', clock_out: null, pay_rate_cents: 3000 }], pos_online_orders: [{ id: 'o1', business_id: 'b1', status: 'ready', order_number: 'A1', customer_name: 'Jo' }], pos_parked_sales: [], pos_sales: [], pos_tables: [] })
})
describe('each step does the real thing, once', () => {
  it('waste kept with no signal and sent twice: one row, the stock down once, the time it was written down', async () => {
    expect((await send('closing_waste', R(1), { product_id: 'p', qty: 2, why: 'expired' }, true)).status).toBe(201); expect((await send('closing_waste', R(1), { product_id: 'p', qty: 2, why: 'expired' }, true)).d.already).toBe(true)
    T().pos_audit_log = []; await send('closing_waste', R(1), { product_id: 'p', qty: 2, why: 'expired' }, true) // the answer was lost before it was written in the log
    expect(T().pos_waste_log).toMatchObject([{ id: R(1), quantity: 2, reason: 'expired', staff_id: null, recorded_at: '2027-01-10T11:00:00.000Z' }]); expect(h.stock).toEqual([-2])
    await send('closing_waste', R(2), { product_id: 'p', qty: 2, why: 'expired' }); expect(h.stock).toEqual([-2, -2]) // two more muffins are two more muffins
    for (const r of [R(3), R(4)]) await send('closing_waste', r, { product_id: 'p', qty: 2, why: 'expired' }, false, '2027-01-10T12:00:00.000Z')
    expect(h.stock).toHaveLength(4) // also within the same minute, which is a double tap anywhere else
  })
  it('clocked out at the time on the till, not when it arrived; already out is done', async () => {
    expect((await send('closing_clock_out', R(1), { id: 't1' }, true)).status).toBe(201); expect(T().pos_timesheets[0]).toMatchObject({ clock_out: '2027-01-10T11:00:00.000Z', hours_worked: 9 })
    expect((await send('closing_clock_out', R(2), { id: 't1' }, true, '2027-01-10T11:30:00.000Z')).status).toBe(201); expect(T().pos_timesheets[0].clock_out).toBe('2027-01-10T11:00:00.000Z')
  })
  it('an order that needs ID: refused at the till, and named on the owner’s page when it came in late', async () => {
    h.order.mockImplementation(async () => Response.json({ error: 'Check ID first.' }, { status: 409 }))
    expect(await send('closing_collected', R(1), { id: 'o1' })).toMatchObject({ status: 409, d: { error: 'Check ID first.' } }); expect(T().pos_audit_log).toEqual([])
    expect((await send('closing_collected', R(2), { id: 'o1' }, true)).status).toBe(201); expect(T().pos_audit_log[0].metadata).toMatchObject({ not_done: 'Check ID first.', session_id: 's1' })
  })
  it('a temperature and tomorrow’s prep are written where their own pages read them', async () => {
    await send('closing_temp', R(1), { place: 'Milk fridge', reading: 9, limit: 5 }); expect(T().pos_temperature_logs).toMatchObject([{ id: R(1), location: 'Milk fridge', reading_c: 9, passed: false, logged_at: '2027-01-10T11:00:00.000Z' }])
    await send('closing_prep', R(2), { product_id: 'p', qty: 12 }); expect(T().pos_production_plans).toMatchObject([{ plan_date: '2027-01-11', product_name: 'Muffin', planned_qty: 12 }])
    expect((await send('closing_prep', R(3), { product_id: 'theirs', qty: 1 })).status).toBe(409)
  })
  it('a step that failed is not written down as done', async () => {
    h.db.failNext['pos_waste_log.insert'] = 'down'; expect((await send('closing_waste', R(1), { product_id: 'p', qty: 2 }, true)).status).toBe(500); expect(T().pos_audit_log).toEqual([]); expect(h.stock).toEqual([])
  })
  it('the lists: one that cannot be read is null and the others stand', async () => {
    h.db.failNext['pos_timesheets.select'] = 'down'; const d = await readDay(h.db.client as never, 'b1')
    expect(d).toMatchObject({ today: '2027-01-10', tomorrow: '2027-01-11', on: null, orders: [{ id: 'o1', label: 'A1 Jo', status: 'ready' }], parked: [], prep: { kept: true }, temps: { kept: false } })
  })
})
