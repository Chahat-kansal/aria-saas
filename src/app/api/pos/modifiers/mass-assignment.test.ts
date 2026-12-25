import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A4 — PATCH wrote every body key but id (business_id included).
// MUTATION CHECK: replace the allow-list loop with `Object.assign(fields, rest)` and these go red.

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

describe('A4 pos/modifiers PATCH', () => {
  it('an attack body never reaches the write; live columns do', async () => {
    const res = await call(PATCH, jsonReq(U + '/modifiers', 'PATCH', { id: 'm1', name: 'Oat', price_adjustment: 0.5, modifier_group: 'Milk', business_id: 'evil' }))
    expect(res.status).toBe(200)
    const w = writesTo('pos_modifiers', 'update')[0]
    // CX-APP-2: a price is saved in both places it is read from (option-price.ts), so it can never be free online again.
    expect(w.payload).toEqual({ name: 'Oat', price_adjustment: 0.5, price_cents: 50 })
    expect(w.filters).toContainEqual(['business_id', 'biz-1'])
  })
  it('a body with no live column is refused, not written', async () => {
    const res = await call(PATCH, jsonReq(U + '/modifiers', 'PATCH', { id: 'm1', available: false }))
    expect(res.status).toBe(400)
    expect(writesTo('pos_modifiers', 'update')).toHaveLength(0)
  })
})
