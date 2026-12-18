import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A4 — PATCH deleted three keys and wrote the rest of the body.
// MUTATION CHECK: replace the allow-list loop with `Object.assign(body, raw)` and this goes red.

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

describe('A4 pos/tables/[id] PATCH', () => {
  it('only live columns are written; the real FloorPlan body reaches the write', async () => {
    const res = await call(PATCH, jsonReq(U + '/tables/t1', 'PATCH', { pos_x: 10, pos_y: 20, id: 'x', business_id: 'evil', created_at: 'y', hacked: true }), { params: Promise.resolve({ id: 't1' }) })
    expect(res.status).toBe(200)
    const p = writesTo('pos_tables', 'update')[0].payload as Record<string, unknown>
    expect(Object.keys(p).sort()).toEqual(['pos_x', 'pos_y', 'updated_at'])
  })
})
