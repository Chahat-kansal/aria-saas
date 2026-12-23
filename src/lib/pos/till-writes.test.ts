import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
const client = { from: (t: string) => h.db.from(t), auth: { getUser: async () => ({ data: { user: { id: 'owner', email: 'o@x.test' } }, error: null }) } }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_: string, f: unknown) => f,
  withBusinessContext: (_: string, f: (r: Request, c: unknown, b: unknown) => unknown) => (r: Request, c: unknown) => f(r, c, { supabase: client, userId: 'owner', businessId: 'A' }),
}))
import { PATCH as CLOSE_TILL } from '@/app/api/pos/cash-sessions/[id]/route'
import { POST as NEW_TRANSFER } from '@/app/api/pos/transfers/route'
import { POST as EXPIRY, GET as EXPIRY_LIST } from '@/app/api/pos/expiry-alerts/route'
import { GET as BALANCES, POST as CHANGE_BALANCE } from '@/app/api/pos/balances/route'
import { GET as STOCK_REPORT } from '@/app/api/pos/reports/inventory/route'

type Fn = (r: Request, c?: unknown) => Promise<Response>
const call = async (f: unknown, body: unknown, ctx?: unknown) => {
  const r = await (f as Fn)(new Request('http://x/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), ctx)
  return { status: r.status, ...(await r.json()) }
}

describe('closing the till takes cash refunds off the cash it expects', () => {
  beforeEach(() => {
    h.db = schemaDb({
      pos_cash_sessions: [{ id: 'cs', business_id: 'A', status: 'open', opening_float: 100, opened_at: '2026-01-01T00:00:00Z' }],
      pos_sales: [
        { id: 'cash1', created_at: '2026-06-01', business_id: 'A', session_id: 'cs', status: 'completed', payment_method: 'cash', total_amount: 80 },
        { id: 'card1', created_at: '2026-06-01', business_id: 'A', session_id: 'cs', status: 'completed', payment_method: 'card', total_amount: 50 },
        // POS-1 — refunds are pos_sales rows. This read pos_sale_returns, a table nothing writes to, so a real
        // cash refund never lowered the cash expected.
        { id: 'r1', created_at: '2026-06-01', business_id: 'A', session_id: 'cs', status: 'refunded', payment_method: 'cash', total_amount: -20 },
        { id: 'r2', created_at: '2026-06-01', business_id: 'A', session_id: 'cs', status: 'refunded', payment_method: 'card', total_amount: -50 },
        { id: 'r3', created_at: '2026-06-01', business_id: 'A', session_id: 'cs', status: 'refunded', payment_method: 'other', payment_subtype: 'store_credit', total_amount: -5 },
      ],
      pos_cash_movements: [],
    })
  })
  const close = () => call(CLOSE_TILL, { actual_cash_cents: 16000 }, { params: { id: 'cs' } })

  it('$100 float + $80 cash − $20 cash refund = $160; the card and store-credit refunds do not count', async () => {
    expect((await close()).status).toBe(200)
    expect(h.db.tables.pos_cash_sessions[0]).toMatchObject({ status: 'closed', expected_cash_cents: 16000, total_refunds: 75 })
  })
  it('refunds that cannot be read stop the close instead of showing a false shortage', async () => {
    h.db.fail['pos_sales:select'] = 'down'
    expect((await close()).status).toBe(500)
    expect(h.db.tables.pos_cash_sessions[0].status).toBe('open')
  })
})

describe('B22 — writing off expired stock records the waste', () => {
  beforeEach(() => { h.db = schemaDb({ pos_products: [{ id: 'milk', business_id: 'A', name: 'Milk', price: 4, cost_price: 1.5, stock_quantity: 10 }] }) })
  it('stock goes down and the waste is logged with its cost', async () => {
    expect(await call(EXPIRY, { action: 'write_off', product_id: 'milk', write_off_qty: 4 })).toMatchObject({ status: 200, new_qty: 6 })
    expect(h.db.tables.pos_waste_log[0]).toMatchObject({ business_id: 'A', product_name: 'Milk', quantity: 4, cost_cents: 600 })
  })
  it('no recorded cost → unknown, never $0', async () => {
    h.db.tables.pos_products[0].cost_price = null
    await call(EXPIRY, { action: 'write_off', product_id: 'milk', write_off_qty: 4 })
    expect(h.db.tables.pos_waste_log[0].cost_cents).toBeNull()
  })
  it('a price from a purchase order beats the catalogue estimate', async () => {
    h.db.tables.pos_purchase_order_lines = [{ id: 'l', business_id: 'A', product_id: 'milk', confirmed_price: 2, created_at: '2026-12-01T00:00:00Z' }]
    await call(EXPIRY, { action: 'write_off', product_id: 'milk', write_off_qty: 4 })
    expect(h.db.tables.pos_waste_log[0].cost_cents).toBe(800)
  })
  it('waste refused → an error, and the stock is untouched', async () => {
    h.db.fail['pos_waste_log:insert'] = 'refused'
    expect((await call(EXPIRY, { action: 'write_off', product_id: 'milk', write_off_qty: 4 })).status).toBe(500)
    expect(h.db.tables.pos_products[0].stock_quantity).toBe(10)
  })
})

describe('the expiry warnings on Purchase Orders', () => {
  beforeEach(() => { h.db = schemaDb({
    pos_products: [{ id: 'milk', business_id: 'A', name: 'Milk', price: 4 }],
    user_active_business: [{ user_id: 'owner', business_id: 'A' }], businesses: [{ id: 'A', user_id: 'owner', is_active: true }],
    pos_expiry_alerts: [{ id: 'e', business_id: 'A', batch_id: 'b', product_id: 'milk', alert_type: 'expiring', acknowledged: false, days_until_expiry: 4, quantity_at_risk: 6, pos_products: { name: 'Milk' }, pos_product_batches: { expiry_date: '2026-12-28' } }],
  }) })
  // The warning row has no date of its own; the screen read one from it and showed "Invalid Date".
  it('carry the date of the batch', async () => {
    expect((await call(EXPIRY_LIST, {})).alerts).toMatchObject([{ product_name: 'Milk', expiry_date: '2026-12-28', quantity_at_risk: 6 }])
  })
  it('say so when they cannot be read', async () => {
    h.db.fail['pos_expiry_alerts:select'] = 'down'
    expect((await call(EXPIRY_LIST, {})).status).toBe(500)
  })
})

describe('customer balances', () => {
  beforeEach(() => { h.db = schemaDb({ user_active_business: [{ user_id: 'owner', business_id: 'A' }], pos_customers: [{ id: 'c1', business_id: 'A', name: 'Ben', balance: 12.5 }, { id: 'c2', business_id: 'B', name: 'Other shop', balance: 40 }] }) })
  it('the list carries the figure the page shows, for this shop only', async () => {
    expect((await call(BALANCES, {})).customers).toMatchObject([{ id: 'c1', account_balance: 12.5 }])
  })
  it('a charge comes off, and a refused save is not called saved', async () => {
    expect(await call(CHANGE_BALANCE, { customer_id: 'c1', amount: 2.4, type: 'debit' })).toMatchObject({ status: 200, new_balance: 10.1 })
    h.db.fail['pos_customers:update'] = 'refused'
    expect((await call(CHANGE_BALANCE, { customer_id: 'c1', amount: 2, type: 'credit' })).status).toBe(500)
    expect(h.db.tables.pos_customers[0].balance).toBe(10.1)
  })
})

describe('the stock report', () => {
  const report = async (q = '') => { const r = await (STOCK_REPORT as unknown as Fn)(new Request('http://x/api?' + q)); return { status: r.status, ...(await r.json()) } }
  beforeEach(() => {
    const now = new Date().toISOString(), p = (id: string, name: string, cost: number | null) => ({ id, business_id: 'A', name, sku: id, price: 10, cost_price: cost, is_active: true, track_stock: true, track_inventory: true })
    h.db = schemaDb({
      pos_products: [p('milk', 'Milk', 2), p('beans', 'Beans', null), p('jam', 'Jam', 1)],
      pos_outlet_inventory: [{ id: 'a', business_id: 'A', product_id: 'milk', items_on_hand: 5 }, { id: 'b', business_id: 'A', product_id: 'beans', items_on_hand: 4 }, { id: 'c', business_id: 'A', product_id: 'jam', items_on_hand: 0 }],
      pos_sales: [{ id: 's', business_id: 'A', status: 'completed', created_at: now }, { id: 'v', business_id: 'A', status: 'voided', created_at: now }],
      pos_sale_items: [{ id: 'i1', business_id: 'A', sale_id: 's', product_id: 'milk', quantity: 60, created_at: now, pos_sales: { status: 'completed' } }, { id: 'i2', business_id: 'A', sale_id: 'v', product_id: 'beans', quantity: 60, created_at: now, pos_sales: { status: 'voided' } }],
    })
  })
  it('gives units a day, days left and value; a voided sale is not a sale; no cost is unknown, never $0', async () => {
    const { products } = await report(), by = (id: string) => products.find((p: { id: string }) => p.id === id)
    expect(by('milk')).toMatchObject({ stock_quantity: 5, avg_daily: 2, days_of_stock: 2.5, cover: 'critical', value_cost: 10, value_retail: 50 })
    expect(by('beans')).toMatchObject({ avg_daily: 0, cover: 'dead', value_cost: null, value_retail: 40 })
    expect(by('jam').cover).toBe('out')
  })
  it('the search and the two filters do something', async () => {
    expect((await report('search=bea')).products.map((p: { id: string }) => p.id)).toEqual(['beans'])
    expect((await report('dead_stock=1')).products.map((p: { id: string }) => p.id)).toEqual(['beans'])
    expect((await report('low_stock=1')).products.map((p: { id: string }) => p.id).sort()).toEqual(['jam', 'milk'])
  })
})

describe('a stock transfer is saved with its products', () => {
  const body = { from_outlet_id: '11111111-1111-4111-8111-111111111111', to_outlet_id: '22222222-2222-4222-8222-222222222222', items: [{ product_id: '33333333-3333-4333-8333-333333333333', product_name: 'Beans', quantity_requested: 3 }] }
  beforeEach(() => { h.db = schemaDb({ pos_outlets: [{ id: body.from_outlet_id, business_id: 'A', name: 'One' }, { id: body.to_outlet_id, business_id: 'A', name: 'Two' }], pos_products: [{ id: body.items[0].product_id, business_id: 'A', name: 'Beans' }] }) })
  it('the lines land', async () => {
    const r = await call(NEW_TRANSFER, body)
    expect(r.error).toBeUndefined()
    expect(h.db.tables.pos_inventory_transfer_items).toMatchObject([{ product_name: 'Beans', quantity_requested: 3 }])
  })
  it('lines refused → the owner is told', async () => {
    h.db.fail['pos_inventory_transfer_items:insert'] = 'refused'
    expect(await call(NEW_TRANSFER, body)).toMatchObject({ status: 500 })
  })
})
