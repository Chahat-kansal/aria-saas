import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A4 — PATCH spread the body (business_id, product_id of any product) into the update.
// MUTATION CHECK: replace the allow-list loop with `Object.assign(updates, rest)` (first red) or drop the product_id ownership check (second red).

vi.mock('@/lib/supabase-server', async () => ({ createServerSupabaseClient: (await import('@/app/api/pos/lr5-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/app/api/pos/lr5-fake-db')).fakeDb() }))
vi.mock('@/lib/api/with-error-capture', async () => {
  const f = await import('@/app/api/pos/lr5-fake-db')
  return {
    withErrorCapture: (_n: string, h: unknown) => h,
    withBusinessContext: (_n: string, h: (req: Request, ctx: unknown, b: unknown) => unknown) =>
      (req: Request, ctx: unknown) => h(req, ctx, { supabase: f.fakeDb(), userId: 'u1', businessId: 'biz-1' }),
  }
})

const U = 'http://aria.test/api/pos'
beforeEach(() => {
  reset()
  state.tables.user_active_business = [{ user_id: 'u1', business_id: 'biz-1' }]
  state.tables.pos_products = [
    { id: 'prod-a', business_id: 'biz-1', businesses: { user_id: 'u1', industry: 'cafe' } },
    { id: 'prod-x', business_id: 'biz-2', businesses: { user_id: 'u2', industry: 'cafe' } },
  ]
})

import { PATCH } from './route'
import { call } from '@/app/api/pos/lr5-fake-db'

const ctx = { params: Promise.resolve({ id: 'prod-a' }) }
describe('A4 pos/products/[id]/variations PATCH', () => {
  it('an attack body never reaches the write; live columns do', async () => {
    const res = await call(PATCH, jsonReq(U + '/products/prod-a/variations', 'PATCH', { variation_id: 'v1', name: 'Large', price: 5, business_id: 'evil', id: 'x', created_at: 'y' }), ctx)
    expect(res.status).toBe(200)
    const p = writesTo('pos_item_variations', 'update')[0].payload as Record<string, unknown>
    expect(Object.keys(p).sort()).toEqual(['name', 'price', 'updated_at'])
  })
  it('moving a variation onto another business\'s product is refused', async () => {
    const res = await call(PATCH, jsonReq(U + '/products/prod-a/variations', 'PATCH', { variation_id: 'v1', product_id: 'prod-x' }), ctx)
    expect(res.status).toBe(403)
    expect(writesTo('pos_item_variations', 'update')).toHaveLength(0)
  })
})
