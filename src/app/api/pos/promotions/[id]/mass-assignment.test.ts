import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A4 — PATCH spread the whole body into the update.
// MUTATION CHECK: spread `...body` in place of `...picked` and this goes red.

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

})

import { PATCH } from './route'
import { call } from '@/app/api/pos/lr5-fake-db'

const ctx = { params: Promise.resolve({ id: 'p1' }) }
describe('A4 pos/promotions/[id] PATCH', () => {
  it('an attack body never reaches the write; the real caller body does', async () => {
    const res = await call(PATCH, jsonReq(U + '/promotions/p1', 'PATCH', { active: false, id: 'x', business_id: 'evil', created_at: 'y' }), ctx)
    expect(res.status).toBe(200)
    const p = writesTo('pos_promotions', 'update')[0].payload as Record<string, unknown>
    expect(Object.keys(p).sort()).toEqual(['active', 'updated_at'])
    expect(p.active).toBe(false)
  })
  it('is_active is still normalised to active', async () => {
    await call(PATCH, jsonReq(U + '/promotions/p1', 'PATCH', { is_active: true }), ctx)
    const p = writesTo('pos_promotions', 'update')[0].payload as Record<string, unknown>
    expect(p.active).toBe(true)
    expect(p).not.toHaveProperty('is_active')
  })
})
