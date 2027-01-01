/** MS-PRICE — a price set is saved, dated, and kept away from the normal prices. MUTATION CHECKS: docs/aria/RUN-MS-PRICE.md. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: (...a: unknown[]) => unknown) => (req: Request) => f(req, {}, { supabase: h.db.client, businessId: 'b1', userId: 'u' }) }))
import * as route from './route'
const S = '11111111-1111-4111-8111-111111111111', N = '22222222-2222-4222-8222-222222222222', P = '33333333-3333-4333-8333-333333333333'
const go = async (method: 'POST' | 'PATCH' | 'DELETE', body?: unknown, id?: string) => (await (route[method] as unknown as (r: Request) => Promise<Response>)(new Request('http://x/api/pos/price-sets' + (id ? '?id=' + id : ''), { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }))).status
const T = () => h.db.tables
beforeEach(() => { h.db = memoryDb({ pos_price_sets: [{ id: S, business_id: 'b1', name: 'Summer', is_default: false }, { id: N, business_id: 'b1', name: 'Normal', is_default: true }], pos_products: [{ id: P, business_id: 'b1' }, { id: N, business_id: 'b2' }], pos_outlets: [], pos_product_prices: [] }) })
const FROM = '2027-01-10T00:00:00.000Z', UNTIL = '2027-02-10T00:00:00.000Z'
describe('price sets', () => {
  it('a name is saved; an item and then its dates; a later item gets the same dates', async () => {
    expect(await go('POST', { name: 'Winter' })).toBe(201); expect(T().pos_price_sets).toHaveLength(3)
    expect(await go('PATCH', { dates: { from: FROM, until: null } }, S)).toBe(400) // nothing in it yet
    expect(await go('PATCH', { item: { product_id: P, price: 4 } }, S)).toBe(200); expect(T().pos_product_prices[0]).toMatchObject({ price: 4, quantity: 1, valid_from: null })
    expect(await go('PATCH', { dates: { from: FROM, until: UNTIL } }, S)).toBe(200); expect(T().pos_product_prices[0]).toMatchObject({ valid_from: FROM, valid_until: UNTIL })
    expect(await go('PATCH', { item: { product_id: P, price: 3, quantity: 6 } }, S)).toBe(200); expect(T().pos_product_prices[1]).toMatchObject({ quantity: 6, valid_from: FROM, valid_until: UNTIL })
    expect(await go('PATCH', { dates: { from: null, until: null } }, S)).toBe(200); expect(T().pos_product_prices.every(r => r.valid_from === null)).toBe(true)
  })
  it('the normal set has no dates and is not deleted; an end before the start and another shop’s item are refused', async () => {
    T().pos_product_prices = [{ id: 'x', business_id: 'b1', price_set_id: N, product_id: P, price: 5 }]
    expect(await go('PATCH', { dates: { from: FROM, until: null } }, N)).toBe(400); expect(await go('DELETE', undefined, N)).toBe(409)
    expect(await go('PATCH', { dates: { from: UNTIL, until: FROM } }, S)).toBe(400); expect(await go('PATCH', { item: { product_id: N, price: 4 } }, S)).toBe(404)
  })
  it('a running set made the normal one stops being charged, and there is only one normal set', async () => {
    T().pos_product_prices = [{ id: 'x', business_id: 'b1', price_set_id: S, product_id: P, price: 4, valid_from: FROM }]
    expect(await go('PATCH', { is_default: true }, S)).toBe(200); expect(T().pos_price_sets.map(s => s.is_default)).toEqual([true, false]); expect(T().pos_product_prices[0].valid_from).toBeNull()
  })
  it('deleting a set takes its own prices only', async () => {
    T().pos_product_prices = [{ id: 'x', business_id: 'b1', price_set_id: S }, { id: 'y', business_id: 'b1', price_set_id: N }]
    expect(await go('DELETE', undefined, S)).toBe(200); expect(T().pos_product_prices.map(r => r.id)).toEqual(['y']); expect(T().pos_price_sets.map(r => r.id)).toEqual([N])
  })
})
