/** POS-2 — keep one back: only a steady habit counts, only the last few, and no names at the till. */
import { beforeEach, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: (...a: unknown[]) => unknown) => (req: Request) => f(req, {}, { supabase: h.db.client, businessId: 'b1', userId: 'u1' }) }))
import { GET } from '@/app/api/pos/keep-back/route'
import { hintFor, keepBack, keepBackOn, whoIsDue, type Bought } from './keep-back'

const TODAY = '2026-12-23', none = new Set<string>()
const came = (days: number[], qty = 1): Bought[] => days.map(d => ({ customer_id: 'jo', product_id: 'pie', day: new Date(Date.parse(TODAY) - d * 86400000).toISOString().slice(0, 10), qty }))
const due = (days: number[]) => whoIsDue(came(days), TODAY, none).length

it('a steady habit that ends today or tomorrow is due', () => {
  expect(whoIsDue(came([28, 21, 14, 7], 2), TODAY, none)).toEqual([{ customerId: 'jo', productId: 'pie', everyDays: 7, lastDay: '2026-12-16', dueDay: TODAY, usualQty: 2, times: 4 }])
  expect(whoIsDue(came([27, 20, 13, 6]), TODAY, none)[0].dueDay).toBe('2026-12-24')
})
it('is not due: too early, long gone, too few times, no steady gap', () => { expect([due([24, 17, 10, 3]), due([40, 33, 26, 19]), due([14, 7]), due([51, 50, 40, 10])]).toEqual([0, 0, 0, 0]) })
it('someone who has been in today is not waited for', () => { expect(whoIsDue(came([28, 21, 14, 7]), TODAY, new Set(['jo']))).toEqual([]) })
it('two lines on one day are one visit', () => { expect(due([21, 21, 14, 7])).toBe(0) })
it('only the last few, and only what is wanted', () => {
  const d = whoIsDue(came([28, 21, 14, 7], 2), TODAY, none), of = (left: number) => keepBack([{ id: 'pie', name: 'Pie', stock_quantity: left }], d, new Map([['jo', 'Jo']]), TODAY)
  expect([of(6).length, of(0).length, of(1)[0].keep, of(5)[0].keep]).toEqual([0, 0, 1, 2])
  expect(of(3)[0]).toMatchObject({ why: 'A regular who buys this is due today.', people: [{ name: 'Jo', why: 'Buys 2 about every 7 days, 4 times so far. Last was Wed 16 Dec, so due today.' }] })
})
it('speaks only when this cart would take what is wanted', () => {
  const k = [{ productId: 'pie', name: 'Pie', left: 2, keep: 1, why: 'Why.', people: [] }], cart = (qty: number) => [{ productId: 'pie', qty }]
  expect([hintFor(k, []), hintFor(k, cart(1)), hintFor(k, cart(2)).map(x => x.text)]).toEqual([[], [], ['Pie: none left after this. Why.']])
})
it('is on until the owner says off', () => { expect([null, {}, { keep_back: { on: true } }, { keep_back: { on: false } }].map(keepBackOn)).toEqual([true, true, true, false]) })

const get = async (q = '') => (await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://x/' + q))).json()
beforeEach(() => {
  const now = Date.now(), at = [28, 21, 14, 7]
  h.db = memoryDb({ businesses: [{ id: 'b1', timezone: 'Australia/Melbourne', enterprise_policies: null }], pos_customers: [{ id: 'jo', business_id: 'b1', name: 'Jo Nguyen' }],
    pos_products: [{ id: 'pie', business_id: 'b1', name: 'Pie', is_active: true, stock_quantity: 2, track_stock: true, track_inventory: true }, { id: 'tea', business_id: 'b1', name: 'Tea', is_active: true, stock_quantity: 1, track_stock: false, track_inventory: true }],
    pos_sales: at.map((d, i) => ({ id: 's' + i, business_id: 'b1', customer_id: 'jo', status: 'completed', created_at: new Date(now - d * 86400000).toISOString() })),
    pos_sale_items: at.flatMap((_, i) => ['pie', 'tea'].map(p => ({ id: p + i, sale_id: 's' + i, product_id: p, quantity: 1, returned_quantity: 0 }))) })
})
it('reads the shop\'s own sales: counted items only, and the till gets no names', async () => {
  const all = await get(); expect(all.items).toMatchObject([{ productId: 'pie', left: 2, keep: 1, people: [{ name: 'Jo Nguyen' }] }])
  const till = await get('?till=1'); expect(till.items).toHaveLength(1); expect(JSON.stringify(till)).not.toMatch(/Jo|jo"/)
})
it('what was brought back was not bought, and off means the till is silent', async () => {
  h.db.tables.pos_sale_items.forEach(i => { i.returned_quantity = 1 }); expect((await get()).items).toEqual([])
  h.db.tables.pos_sale_items.forEach(i => { i.returned_quantity = 0 }); h.db.tables.businesses[0].enterprise_policies = { keep_back: { on: false } }
  expect(await get('?till=1')).toEqual({ on: false, items: [] }); expect((await get()).items).toHaveLength(1)
})
