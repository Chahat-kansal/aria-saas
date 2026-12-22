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
import { POST as EXPIRY } from '@/app/api/pos/expiry-alerts/route'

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
