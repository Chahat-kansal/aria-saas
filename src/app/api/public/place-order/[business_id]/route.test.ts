// EXTERNAL-1 — the route itself: a refused order writes nothing and asks Stripe for nothing.
import { beforeEach, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => { process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://db.test'; process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'k'; return { writes: [] as Array<[string, string, Record<string, unknown>]>, intents: [] as unknown[], tables: {} as Record<string, unknown[]>, sale: vi.fn(), pay: 'acct_shop' as string | null, on: [] as unknown[], refuse: null as string | null } })
vi.mock('stripe', () => ({ default: class { paymentIntents = { create: async (a: unknown, o: unknown) => { h.intents.push(a); h.on.push(o); return { id: 'pi', client_secret: 's', status: 'requires_payment_method' } } } } }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => {
  const q: Record<string, unknown> = {}
  const rows = () => (h.tables[t] ?? [])
  for (const k of ['select', 'eq', 'in', 'is', 'order', 'limit', 'range']) q[k] = () => q
  for (const op of ['insert', 'update']) q[op] = (v: Record<string, unknown>) => { h.writes.push([t, op, v]); return q }
  q.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null })
  q.single = async () => ({ data: { id: 'new', order_number: 'ONL-1' }, error: null })
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok)
  return q
} }) }))
vi.mock('@/lib/aria/resolve-business', () => ({ resolveBusinessId: async () => 'biz' }))
vi.mock('@/lib/cx/get-cx-session', () => ({ getCxSession: async () => ({ identity_id: 'i', phone: '+61400000000', email: null }) }))
vi.mock('@/lib/loyalty/membership', () => ({ linkOrCreateMembership: async () => {} }))
vi.mock('@/lib/pos/create-sale', () => ({ createSale: (...a: unknown[]) => { h.sale(...a); return h.refuse ? { sale: null, error: h.refuse, status: 400 } : { sale: { id: 'sale' }, error: null } } }))
vi.mock('@/lib/aria/customer-pii', () => ({ encryptCustomerPII: () => ({}) }))
vi.mock('@/lib/payments/shop-stripe', async o => ({ ...(await o<object>()), shopAccount: async () => (h.pay ? { ok: true, account: h.pay } : { ok: false, why: 'no' }) }))
import { POST } from './route'

const send = async (body: unknown) => { const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), { params: { business_id: 'biz' } }); return { status: r.status, body: await r.json() } }
beforeEach(() => {
  h.writes.length = 0; h.intents.length = 0; h.sale.mockClear(); h.refuse = null; h.pay = 'acct_shop'; h.on.length = 0
  h.tables = {
    businesses: [{ id: 'biz', timezone: 'Australia/Melbourne' }], pos_customers: [{ id: 'c', name: null, phone: null }],
    pos_products: [{ id: 'p', name: 'Acai Bowl', price: 15, is_active: true }],
    pos_online_settings: [{ enabled: true, accept_orders: true, delivery_enabled: true, delivery_fee: 5, prep_time_minutes: 20 }],
    pos_outlets: [{ id: 'outlet' }], menu_configs: [],
  }
})

it('a minus line is refused: no order, no sale, no card payment', async () => {
  const r = await send({ payment_method: 'pay_online', items: [{ product_id: 'p', product_name: 'x', quantity: 2 }, { product_id: 'p', product_name: 'x', quantity: -1 }] })
  expect(r.status).toBe(400)
  expect([h.writes, h.intents, h.sale.mock.calls]).toEqual([[], [], []])
})

it('a delivery order keeps its address, its outlet and its fee, and the card is charged the same total', async () => {
  const r = await send({ customer_name: 'Sam', payment_method: 'pay_online', fulfillment_type: 'delivery', delivery_address: '12 Smith St', items: [{ product_id: 'p', product_name: 'HACKED', quantity: 2, unit_price: 15 }] })
  expect(r).toMatchObject({ status: 200, body: { total: 35, estimated_ready_minutes: 20 } })
  const order = h.writes.find(w => w[0] === 'pos_online_orders' && w[1] === 'insert')![2]
  expect(order).toMatchObject({ customer_name: 'Sam', delivery_address: '12 Smith St', delivery_fee: 5, subtotal: 30, total: 35, outlet_id: 'outlet', items: [{ product_name: 'Acai Bowl' }] })
  expect(h.intents[0]).toMatchObject({ amount: 3500 })
  expect(h.sale.mock.calls[0][1]).toMatchObject({ totalAmount: 35, subtotal: 30 })
})

// MS-MONEY (M93d) — the shop's own Stripe account, or no card payment at all.
it('no Stripe account: a card order is still taken, to be paid at the shop, and no card is asked for', async () => {
  h.pay = null; const items = [{ product_id: 'p', product_name: 'x', quantity: 1 }]
  const r = await send({ payment_method: 'pay_online', items }); expect(r).toMatchObject({ status: 200, body: { ok: true, pay_at_shop: true } }); expect(r.body).not.toHaveProperty('stripe_client_secret')
  expect(h.intents).toEqual([]); expect(h.sale.mock.calls[0][1]).toMatchObject({ paymentMethod: 'other', status: 'completed' })
  expect((await send({ payment_method: 'pay_on_pickup', items })).status).toBe(200); expect(h.intents).toEqual([])
})
it('with one, the card is charged on that account and the page is told which', async () => {
  expect((await send({ payment_method: 'pay_online', items: [{ product_id: 'p', product_name: 'x', quantity: 1 }] })).body).toMatchObject({ stripe_account: 'acct_shop' }); expect(h.on[0]).toMatchObject({ stripeAccount: 'acct_shop' })
})

it('ordering switched off is refused on the server, not only hidden on the page', async () => {
  h.tables.pos_online_settings = [{ enabled: false, accept_orders: true }]
  expect((await send({ items: [{ product_id: 'p', product_name: 'x', quantity: 1 }] })).status).toBe(403)
  expect(h.writes).toEqual([])
})

// POS-1 — the last one goes between the check and the sale. The card used to be charged anyway.
it('an item that sells out while the order is being placed: no card payment, and the order is cancelled', async () => {
  h.refuse = 'Insufficient stock for: Acai Bowl'
  const r = await send({ payment_method: 'pay_online', items: [{ product_id: 'p', product_name: 'x', quantity: 1 }] })
  expect(r.status).toBe(409); expect(r.body.error).toMatch(/^Acai Bowl has just sold out\. You have not been charged/)
  expect(h.intents).toEqual([])
  expect(h.writes.at(-1)).toMatchObject(['pos_online_orders', 'update', { status: 'cancelled' }])
})

// M222 — 18+ goods online. Mutation: take the age question out of the route and these go red.
const wine = { id: 'w', name: 'Shiraz', price: 20, is_active: true, alcohol_percentage: '14.5' }
const order = (more: Record<string, unknown> = {}) => send({ payment_method: 'pay_online', items: [{ product_id: 'w', product_name: 'x', quantity: 1 }], ...more })
it('asks for a date of birth before an 18+ item is ordered, and nothing is written or charged until then', async () => {
  h.tables.pos_products = [wine]
  expect(await order()).toMatchObject({ status: 409, body: { age_needed: ['Shiraz'] } })
  expect(await order({ date_of_birth: 'soon' })).toMatchObject({ status: 409, body: { age_needed: ['Shiraz'], error: 'Please check your date of birth.' } })
  expect([h.writes, h.intents, h.sale.mock.calls]).toEqual([[], [], []])
})
it('18 or over: the order is placed, the line is marked 18+, and the date is nowhere', async () => {
  h.tables.pos_products = [wine]
  expect((await order({ date_of_birth: '1990-05-17' })).status).toBe(200)
  expect(h.writes.find(w => w[0] === 'pos_online_orders' && w[1] === 'insert')![2]).toMatchObject({ items: [{ product_name: 'Shiraz', age_restricted: true }] })
  expect(JSON.stringify([h.writes, h.intents, h.sale.mock.calls])).not.toContain('1990')
})
it('under 18: refused, on the refusal list without the date, and no order', async () => {
  h.tables.pos_products = [wine]
  const birth = `${new Date().getFullYear() - 10}-01-02`
  expect(await order({ date_of_birth: birth })).toMatchObject({ status: 403, body: { under_18: true } })
  expect(h.writes).toEqual([['pos_audit_log', 'insert', expect.objectContaining({ action: 'age_refused', reason_code: 'under_18', metadata: expect.objectContaining({ where: 'online', items: ['Shiraz'] }) })]])
  expect(JSON.stringify(h.writes)).not.toContain(birth)
})
it('M224 — outside the licence hours alcohol is refused with the reason; everything else is not', async () => {
  h.tables.pos_products = [wine]
  const no = Array.from({ length: 7 }, () => null) as unknown[]; no[(new Date().getUTCDay() + 3) % 7] = { open: '10:00', close: '10:01' }
  h.tables.businesses = [{ id: 'biz', timezone: 'Australia/Melbourne', enterprise_policies: { alcohol_hours: { mode: 'warn', days: no } } }]
  const r = await order({ date_of_birth: '1990-05-17' })
  expect(r.status).toBe(409); expect(r.body.error).toMatch(/^The liquor licence does not allow alcohol to be sold on .+\. Please take Shiraz out/)
  expect(h.writes).toEqual([])
  h.tables.pos_products = [{ id: 'w', name: 'Acai Bowl', price: 15, is_active: true }]
  expect((await order()).status).toBe(200)
})
