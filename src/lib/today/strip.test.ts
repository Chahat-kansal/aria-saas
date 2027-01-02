import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ me: null as unknown, tillUser: null as unknown, staff: 0, salesRead: 0, sold: [] as Array<{ created_at: string; total_amount: number }>, orders: [] as unknown[], fail: '' }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  const r = t === h.fail ? { data: null, error: { message: 'down' }, count: null } : { data: t === 'pos_purchase_orders' ? h.orders : t === 'pos_suppliers' ? { name: 'Bean Co' } : t === 'businesses' ? { business_state: 'VIC' } : [], error: null, count: t === 'pos_users' ? h.staff : t === 'aria_autopilot_actions' ? 2 : 0 }
  const q: Record<string, unknown> = { then: (ok: (x: unknown) => unknown, no: (x: unknown) => unknown) => Promise.resolve(r).then(ok, no) }
  for (const m of ['select', 'eq', 'gte', 'lte', 'order', 'limit', 'maybeSingle', 'in', 'like']) q[m] = () => q
  return q
} } }))
vi.mock('@/lib/owner-app/owner-route', () => ({ ownerRouteContext: async () => ({ ok: true, userId: 'u', businessId: 'b' }) }))
vi.mock('@/lib/access/membership', async o => ({ ...(await o<object>()), resolveMembership: async () => h.me }))
vi.mock('@/lib/pos/check-permission', async o => ({ ...(await o<object>()), getPosUser: async () => h.tillUser }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/money/trading-day', async o => ({ ...(await o<object>()), dayRunsOver: async () => 0, salesToday: async () => { h.salesRead++; return { day: '2027-01-02', start: '', revenue: 412.4, transaction_count: 31 } } }))
vi.mock('@/lib/money/load', () => ({ billsDueBy: async () => [{ supplier: 'X', amount: 5, due: '2026-12-01', late: true }] }))
vi.mock('@/lib/staff/scheduler-load', () => ({ loadSales: async () => h.sold }))

import { GET } from '@/app/api/today/strip/route'
import { shopForecast } from '@/lib/forecast/item-forecast-load'
import { deliveryWords, needsWords, salesWords, seesTakings, type Strip } from './strip'

const ask = async (q = '') => (await GET(new Request('http://x/api/today/strip?business_id=b' + q), { params: {} } as never)).json() as Promise<Strip>
const ID = '33333333-3333-4333-8333-333333333333'
beforeEach(() => { h.me = { role: 'owner', is_owner: true, permissions: {} }; h.tillUser = null; h.staff = 0; h.salesRead = 0; h.fail = ''; h.orders = [] })

describe('who sees takings', () => {
  it('the owner on Home does', async () => { const s = await ask(); expect(s.sales?.taken).toBe(412.4); expect(s.needs).toHaveLength(2) })
  it('a barista signed in on the owner’s till does not, and the sales are not even read', async () => {
    h.tillUser = { id: ID, role: 'cashier', permissions: { can_view_reports: false } }
    const s = await ask('&till=1&till_user=' + ID); expect(s.sales).toBeNull(); expect(s.needs).toBeNull(); expect(h.salesRead).toBe(0)
  })
  it('a till user who is not found does not', async () => { expect((await ask('&till=1&till_user=' + ID)).sales).toBeNull() })
  it('nobody signed in on a shop with staff logins: hidden', async () => { h.staff = 3; expect((await ask('&till=1')).sales).toBeNull() })
  it('a shop with no staff logins is the owner alone: shown', async () => { expect((await ask('&till=1')).sales?.count).toBe(31) })
  it('a cashier’s own login never does, whatever the till says', async () => { h.me = null; expect((await ask('&till=1&till_user=owner')).sales).toBeNull(); expect(seesTakings(false, { on: true, user: 'owner', userMay: true, hasStaffLogins: false })).toBe(false) })
})

describe('the words', () => {
  const s: Strip = { sales: { taken: 412.4, count: 31, weekday: 'Saturday', forecast: null }, delivery: null, needs: [], unread: [] }
  it('no forecast says so', () => { expect(salesWords(s)).toBe('$412 today. Not enough past Saturdays for a forecast') })
  it('a forecast carries how far out it has been', () => { expect(salesWords({ ...s, sales: { ...s.sales!, forecast: { amount: 1240, out_by: 150, guess: false } } })).toBe('$412 of about $1,240 expected today (usually out by $150)') })
  it('a failed read is said, not zero', async () => {
    h.fail = 'pos_purchase_orders'; expect(deliveryWords(await ask())).toBe('Deliveries could not be read just now')
    h.fail = 'aria_autopilot_actions'; expect(needsWords(await ask())?.says).toBe('What needs you could not be read just now')
  })
  it('a draft order is not a delivery', async () => {
    h.orders = [{ id: '1', supplier_id: 's', expected_date: '2026-12-31', status: 'draft' }]; expect((await ask()).delivery).toBeNull()
    h.orders = [{ id: '1', supplier_id: 's', expected_date: '2026-12-31', status: 'sent' }]; expect((await ask()).delivery?.supplier).toBe('Bean Co')
  })
  it('late is late', () => { expect(deliveryWords({ ...s, delivery: { supplier: 'Bean Co', date: '2026-12-31', in_days: -2, more: 0 } })).toContain('is not received') })
})

describe('the day’s forecast', () => {
  const day = '2027-01-02', back = (n: number) => new Date(Date.parse(day + 'T02:00:00Z') - n * 86_400_000).toISOString()
  it('three Saturdays are not enough', async () => { h.sold = [7, 14, 21].map(n => ({ created_at: back(n), total_amount: 900 })); expect((await shopForecast('b1', day, 'Australia/Melbourne', 0)).ok).toBe(false) })
  it('four are (Boxing Day is skipped), and today’s own sales are not in it', async () => { h.sold = [0, 7, 14, 21, 28, 35].map(n => ({ created_at: back(n), total_amount: n ? 900 : 5000 })); expect(await shopForecast('b2', day, 'Australia/Melbourne', 0)).toMatchObject({ ok: true, amount: 900 }) })
})
