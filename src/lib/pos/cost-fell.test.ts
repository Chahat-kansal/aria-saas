/** M108c, M104e — cost down, price the same; and other shops' prices that were really seen. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, cards: [] as Array<Record<string, unknown>> }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async (p: Record<string, unknown>) => { h.cards.push(p); h.db.tables.aria_autopilot_actions.push({ id: 'd' + h.cards.length, business_id: p.business_id, kind: p.kind, action_data: p.payload, created_at: new Date().toISOString() }); return 'd' + h.cards.length } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: (r: Request, c: unknown, b: unknown) => unknown) => (r: Request, c: unknown) => f(r, c, { supabase: h.db.client, userId: 'u', businessId: 'b1' }) }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => null }))
import { costFell, marginOf } from './cost-fell'
import { runCostFell } from './cost-fell-run'
import { GET } from '@/app/api/pos/products/[id]/seen-prices/route'

const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString()
const R = (at: string, cost: number) => ({ at, cost })
it('a fall needs two deliveries and more than a rounding; it is dated from the first cheap one', () => {
  expect(costFell([R(ago(9), 2)], 5, null)).toBeNull(); expect(costFell([R(ago(9), 2), R(ago(1), 1.98)], 5, null)).toBeNull(); expect(costFell([R(ago(9), 2), R(ago(1), 3)], 5, null)).toBeNull()
  const a = ago(9), b = ago(5); expect(costFell([R(ago(1), 1.5), R(a, 2), R(b, 1.5)], 5, { at: ago(12), price: 5 })).toMatchObject({ from: 2, to: 1.5, at: b, was_at: a, price: 'same' })
  expect(costFell([R(a, 2), R(b, 1.5)], 5, { at: a, price: 4.5 })!.price).toBe('moved'); expect(costFell([R(a, 2), R(b, 1.5)], 5, null)!.price).toBe('unknown')
  expect(marginOf(5, null)).toBeNull(); expect(marginOf(5, 2)).toBe(60)
})
const at = { old: ago(20), cheap: ago(3) }
beforeEach(() => {
  h.cards = []
  h.db = memoryDb({
    pos_purchase_orders: [{ id: 'o1', business_id: 'b1', status: 'received', received_at: at.old }, { id: 'o2', business_id: 'b1', status: 'received', received_at: at.cheap }],
    pos_purchase_order_items: [{ id: 'i1', order_id: 'o1', product_id: 'p', unit_cost: 2, quantity_received: 10 }, { id: 'i2', order_id: 'o2', product_id: 'p', unit_cost: 1.5, quantity_received: 10 }], pos_purchase_order_lines: [],
    pos_products: [{ id: 'p', business_id: 'b1', name: 'Beans', price: 5, is_active: true, deleted_at: null }], pos_sale_items: [{ id: 's', business_id: 'b1', product_id: 'p', unit_price: 5, created_at: ago(10) }], aria_autopilot_actions: [],
    pos_market_price_cache: [], competitor_price_cache: [],
  })
})
describe('the card', () => {
  it('one card with recorded figures, once', async () => {
    expect(await runCostFell(h.db.client as never, 'b1')).toMatchObject({ items: 1 }); expect(h.cards[0]).toMatchObject({ title: 'Your cost of Beans fell. Your price has not moved.' }); expect(h.cards[0].subtitle).toContain('cost A$2.00 to A$1.50, price still A$5.00 (you keep 60% before, 70% now)')
    expect((await runCostFell(h.db.client as never, 'b1')).items).toBe(0); expect(h.cards).toHaveLength(1)
  })
  it.each([['no earlier sale: unknown, so nothing is said', (t: MemoryDb['tables']) => { t.pos_sale_items = [] }], ['the price was changed', (t: MemoryDb['tables']) => { t.pos_products[0].price = 4.5 }], ['the only earlier sale was at a member price', (t: MemoryDb['tables']) => { t.pos_sale_items[0].price_override_reason = 'Member price' }], ['never received', (t: MemoryDb['tables']) => { t.pos_purchase_order_items[1].quantity_received = 0 }], ['old news', (t: MemoryDb['tables']) => { t.pos_purchase_orders[1].received_at = ago(15) }]])('%s', async (_n, f) => { f(h.db.tables); expect((await runCostFell(h.db.client as never, 'b1')).items).toBe(0) })
})
it('the panel: only prices with a page to open, the newest from each shop; no cost says so', async () => {
  h.db.tables.pos_purchase_order_items = []
  h.db.tables.pos_market_price_cache = [{ business_id: 'b1', product_id: 'p', source_name: 'Coles', source_url: 'https://coles.com.au/x', shelf_price: 4, fetched_at: ago(2) }, { business_id: 'b1', product_id: 'p', source_name: 'Coles', source_url: 'https://coles.com.au/x', shelf_price: 3, fetched_at: ago(40) }, { business_id: 'b1', product_id: 'p', source_name: 'Bad', source_url: 'javascript:alert(1)', shelf_price: 1, fetched_at: ago(1) }]
  h.db.tables.competitor_price_cache = [{ business_id: 'b1', product_name: 'Beans', competitor_name: 'Corner', competitor_price_cents: 600, confidence: 'high', found_url: null, searched_at: ago(1) }, { business_id: 'b1', product_name: 'Beans', competitor_name: 'Mill', competitor_address: '1 High St', competitor_price_cents: 550, confidence: 'high', found_url: 'https://mill.au/', searched_at: ago(1) }, { business_id: 'b1', product_name: 'Beans', competitor_name: 'Guess', competitor_price_cents: 100, confidence: 'low', found_url: 'https://g.au/', searched_at: ago(1) }]
  const d = await (await (GET as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t/'), { params: { id: 'p' } })).json()
  expect(d.seen.map((s: { who: string; price: number }) => [s.who, s.price])).toEqual([['Coles', 4], ['Mill', 5.5]]); expect(d).toMatchObject({ price: 5, cost: null, margin: null, fell: null })
})
