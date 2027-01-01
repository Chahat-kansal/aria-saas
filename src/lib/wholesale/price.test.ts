import { beforeEach, describe, expect, it, vi } from 'vitest'
import { execSync } from 'child_process'
import { readFileSync } from 'fs'
import { makeTestDb, type TestDb } from '@/lib/aria/proactive/test-db'

const h = vi.hoisted(() => ({ db: null as unknown as TestDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) }, from: (t: string) => h.db.from(t) }) }))
import { needsPrice, wholesalePrice } from './price'
import { POST as addLine } from '@/app/api/wholesale/orders/[id]/items/route'
import { POST as send } from '@/app/api/wholesale/orders/[id]/send/route'
import { POST as invoice } from '@/app/api/wholesale/orders/[id]/generate-invoice/route'
import { PATCH as change } from '@/app/api/wholesale/orders/[id]/route'
import { PATCH as typed } from '@/app/api/wholesale/orders/[id]/items/[itemId]/route'

const P = '11111111-1111-4111-8111-111111111111', ctx = { params: { id: 'o1', itemId: 'i1' } }
const req = (b?: unknown) => new Request('http://x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })
const seed = (price: number | null, tier = 0, items: Array<Record<string, unknown>> = []) => { h.db = makeTestDb({ businesses: [{ id: 'b1', user_id: 'u1' }], wholesale_orders: [{ id: 'o1', business_id: 'b1', customer_id: 'c1', status: 'draft' }], customers: [{ id: 'c1', business_id: 'b1', wholesale_tier: tier }], pos_products: [{ id: P, business_id: 'b1', name: 'Beans', price, cost_price: 4 }], wholesale_order_items: items }) }
const line = async (b = {}) => (await (await addLine(req({ product_id: P, name: 'Beans', quantity: 2, ...b }), ctx as never)).json()).item
beforeEach(() => seed(10))

describe('a wholesale line nobody priced', () => {
  it('uses the tier, then the list price, and never the cost', async () => {
    expect([wholesalePrice(10, 0), wholesalePrice(10, 2), wholesalePrice(0, 2), wholesalePrice(null, 0)]).toEqual([10, 7.8, null, null])
    expect((await line()).unit_price).toBe(10)
    seed(10, 3); expect((await line()).unit_price).toBe(7)
    expect((await line({ unit_price_override: 3 })).unit_price).toBe(3)
  })
  it('with neither, it waits: nothing sent, invoiced or confirmed until a person types a price', async () => {
    seed(null); const l = await line()
    expect([l.unit_price, l.line_total, needsPrice(l)]).toEqual([0, 0, true])
    for (const r of [await send(req(), ctx as never), await invoice(req(), ctx as never), await change(req({ status: 'confirmed' }), ctx as never)]) { expect(r.status).toBe(422); expect((await r.json()).error).toContain('Type a price for Beans') }
    expect(h.db.tables.wholesale_orders[0].status).toBe('draft')
    Object.assign(h.db.tables.wholesale_order_items[0], { id: 'i1' })
    expect((await typed(req({ unit_price: 0 }), ctx as never)).status).toBe(200) // given away on purpose
    expect(needsPrice(h.db.tables.wholesale_order_items[0])).toBe(false)
    expect((await change(req({ status: 'confirmed' }), ctx as never)).status).toBe(200)
  })
  it('the typed price carries the GST its item has', async () => {
    for (const [rate, gst] of [[0, 0], [10, 5]]) {
      seed(null, 0, [{ id: 'i1', order_id: 'o1', product_id: P, name: 'Beans', unit_price: 0, retail_price: null, quantity: 2, line_total: 0 }])
      h.db.tables.pos_products[0].tax_code_id = 't1'; h.db.tables.pos_tax_codes = [{ id: 't1', rate }]
      const { item } = await (await typed(req({ unit_price: 25 }), ctx as never)).json()
      expect([item.line_total, item.gst_amount]).toEqual([50, gst])
    }
  })
  it('an order saved before this is not caught', async () => {
    seed(null, 0, [{ id: 'i1', order_id: 'o1', name: 'Free sample', unit_price: 0, retail_price: 0, quantity: 1, line_total: 0 }])
    expect((await change(req({ status: 'confirmed' }), ctx as never)).status).toBe(200)
  })
  it('there is one rule: no second copy, and no cost in it', () => {
    expect(execSync("grep -rlE 'retail \\* 0\\.(85|78|7)|calcWholesalePrice' src --include=*.ts --include=*.tsx || true", { encoding: 'utf8' }).split('\n').filter(f => f && !f.endsWith('.test.ts'))).toEqual([])
    for (const f of ['src/app/dashboard/wholesale/new/page.tsx', 'src/app/api/wholesale/orders/[id]/items/route.ts', 'src/app/api/wholesale/orders/from-email/route.ts']) expect(readFileSync(f, 'utf8')).not.toContain('cost_price')
  })
})
