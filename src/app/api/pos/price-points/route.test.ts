import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A1 — PATCH wrote the raw body (and could move a price point onto another business's product); POST never checked product_id.
// MUTATION CHECK: replace the allow-list loop with `Object.assign(body, raw)`, or drop either product ownership check.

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
  state.tables.pos_price_points = [{ id: 'pp1', product_id: 'prod-own' }]
  state.tables.pos_products = [{ id: 'prod-own', business_id: 'biz-1' }, { id: 'prod-own2', business_id: 'biz-1' }, { id: 'prod-other', business_id: 'biz-2' }]
})

import { PATCH, POST } from './route'
import { call, expectNoProtected } from '@/app/api/pos/lr5-fake-db'

describe('A1 price-points', () => {
  it('PATCH: an attack body never reaches the write', async () => {
    const res = await call(PATCH, jsonReq(U + '/price-points?id=pp1', 'PATCH', { price: 5, id: 'x', created_at: '2000-01-01', business_id: 'evil', hacked: 1 }))
    expect(res.status).toBe(200)
    const w = writesTo('pos_price_points', 'update')[0].payload as Record<string, unknown>
    expect(expectNoProtected(w)).toEqual([])
    expect(w).toEqual({ price: 5 })
  })
  it('PATCH: product_id of another business is refused and nothing is written', async () => {
    const res = await call(PATCH, jsonReq(U + '/price-points?id=pp1', 'PATCH', { product_id: 'prod-other' }))
    expect(res.status).toBe(403)
    expect(writesTo('pos_price_points', 'update')).toHaveLength(0)
  })
  it('PATCH: a real caller body reaches the write unchanged', async () => {
    const res = await call(PATCH, jsonReq(U + '/price-points?id=pp1', 'PATCH', { product_id: 'prod-own2', price: 10, cost: 4, quantity: 6 }))
    expect(res.status).toBe(200)
    expect(writesTo('pos_price_points', 'update')[0].payload).toEqual({ product_id: 'prod-own2', price: 10, cost: 4, quantity: 6, margin_percent: 60 })
  })
  it('POST: product_id of another business is refused', async () => {
    const res = await call(POST, jsonReq(U + '/price-points', 'POST', { product_id: 'prod-other', quantity: 6, price: 10 }))
    expect(res.status).toBe(403)
    expect(writesTo('pos_price_points', 'insert')).toHaveLength(0)
  })
  it('POST: own product inserts', async () => {
    const res = await call(POST, jsonReq(U + '/price-points', 'POST', { product_id: 'prod-own', quantity: 6, price: 10 }))
    expect(res.status).toBe(200)
    expect(writesTo('pos_price_points', 'insert')[0].payload).toMatchObject({ product_id: 'prod-own', quantity: 6, price: 10 })
  })
})
