/** TILL-FIX-1 — what /api/pos/sale checks before it trusts a till: the reward, the business, the time. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const B1 = 'aaaaaaaa-1111-4111-8111-111111111111', B2 = 'bbbbbbbb-1111-4111-8111-111111111111'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, sale: vi.fn() }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (t: string) => h.db.client.from(t), auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }) }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, setSentryContext: () => {} }))
vi.mock('@/lib/pos/create-sale', () => ({ createSale: h.sale }))
vi.mock('@/lib/pos/check-permission', () => ({ getPosUser: async () => ({ id: 'p1' }), resolvePermissions: () => ({ max_discount_pct: 10 }), writeAuditLog: async () => {} }))
import { POST } from './route'

const send = (over: Record<string, unknown> = {}) => (POST as (r: Request) => Promise<Response>)(new Request('http://t', { method: 'POST', body: JSON.stringify({
  items: [{ product_id: 'fw', product_name: 'Flat White', quantity: 1, unit_price: 5, line_total: 5 }], customer_id: 'c1', payment_method: 'card', pos_user_id: 'p1',
  subtotal: 5, discount_amount: 5, total_amount: 0, applied_discounts: [{ promotion_id: 'loyalty-redeem-r1', promotion_name: 'Free Flat White', type: 'amount_off', amount_off: 5 }], ...over }) }))
const made = () => h.sale.mock.calls[0]?.[1]
beforeEach(() => {
  h.sale.mockReset().mockResolvedValue({ sale: { id: 's1' }, error: null, status: 200 })
  h.db = memoryDb({ user_active_business: [{ user_id: 'u1', business_id: B1 }], pos_customers: [{ id: 'c1', business_id: B1, points_balance: 200, stamps_count: 0 }], pos_loyalty_config: [{ business_id: B1, point_value_cents: 1, stamps_to_reward: 10 }],
    loyalty_reward_rules: [{ id: 'r1', business_id: B1, is_active: true, rule_type: 'redemption', threshold_value: 200, points_value: 0, config: { name: 'Free Flat White', product_id: 'fw' } }] })
})

describe('a reward on the bill', () => {
  it('stands when the points cover it, and is not counted against the cashier\'s discount limit', async () => {
    expect((await send()).status).toBe(200); expect(made()).toMatchObject({ discountAmount: 5, totalAmount: 0 })
  })
  it('comes off again when the points are short', async () => {
    h.db.tables.pos_customers[0].points_balance = 199; await send(); expect(made()).toMatchObject({ discountAmount: 0, totalAmount: 5 })
  })
  it('is worth its item, never more, and nothing when the item is not there', async () => {
    await send({ discount_amount: 9, total_amount: 11, items: [{ product_id: 'fw', quantity: 4, unit_price: 5, line_total: 20 }], applied_discounts: [{ promotion_id: 'loyalty-redeem-r1', promotion_name: 'x', type: 'amount_off', amount_off: 9 }], subtotal: 20 })
    expect(made()).toMatchObject({ discountAmount: 5, totalAmount: 15 }); h.sale.mockClear()
    await send({ items: [{ product_id: 'cake', quantity: 1, unit_price: 5, line_total: 5 }] }); expect(made()).toMatchObject({ discountAmount: 0, totalAmount: 5 })
  })
  // POS-1 — "any pastry" is a category, and a stamp card took nothing off the bill.
  it('a reward for a category reads the category here, not from the till', async () => {
    h.db.tables.loyalty_reward_rules[0].config = { name: 'Any pastry', product_ids: [], category_ids: ['cat'] }
    h.db.tables.pos_products = [{ id: 'fw', business_id: B1, category_id: 'cat' }]; await send(); expect(made()).toMatchObject({ discountAmount: 5, totalAmount: 0 }); h.sale.mockClear()
    h.db.tables.pos_products = [{ id: 'fw', business_id: B1, category_id: 'other' }]
    await send({ items: [{ product_id: 'fw', category_id: 'cat', quantity: 1, unit_price: 5, line_total: 5 }] }); expect(made()).toMatchObject({ discountAmount: 0, totalAmount: 5 })
  })
  it('a full stamp card pays for one of its items, and only that', async () => {
    h.db.tables.loyalty_reward_rules.push({ id: 'st', business_id: B1, is_active: true, rule_type: 'stamp_reward', threshold_value: null, points_value: 0, config: { product_ids: ['fw'] } })
    const card = { items: [{ product_id: 'fw', quantity: 2, unit_price: 5, line_total: 10 }], subtotal: 10, discount_amount: 10, total_amount: 0, applied_discounts: [{ promotion_id: 'loyalty-redeem-stamp', promotion_name: 'Free', type: 'amount_off', amount_off: 10 }] }
    h.db.tables.pos_customers[0].stamps_count = 10; await send(card); expect(made()).toMatchObject({ discountAmount: 5, totalAmount: 5 }); h.sale.mockClear()
    h.db.tables.pos_customers[0].stamps_count = 9; await send(card); expect(made()).toMatchObject({ discountAmount: 0, totalAmount: 10 })
  })
  it('a hand-made discount is still held to the limit', async () => {
    expect((await send({ applied_discounts: [], discount_amount: 1, total_amount: 4 })).status).toBe(403)
  })
})

describe('a sale sent later', () => {
  const plain = { applied_discounts: [], discount_amount: 0, total_amount: 5 }
  it('does not land in another business\'s books', async () => {
    expect((await send({ ...plain, idempotency_key: `sale-${B2}-ses1-x` })).status).toBe(409); expect(h.sale).not.toHaveBeenCalled()
    expect((await send({ ...plain, idempotency_key: `sale-${B1}-ses1-x` })).status).toBe(200)
  })
  it('says when it was really sold', async () => {
    await send({ ...plain, queued_at: '2026-12-22T05:00:00.000Z' }); expect(made().synced).toEqual({ fromOffline: true, queuedAt: '2026-12-22T05:00:00.000Z' })
    h.sale.mockClear(); await send(plain); expect(made().synced).toBeNull()
  })
})
