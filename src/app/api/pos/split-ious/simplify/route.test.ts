import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A5 — group_id was never checked against the caller's business.
// MUTATION CHECK: drop the split_groups ownership check and the first test goes red.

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
  state.tables.split_groups = [{ id: 'g1', business_id: 'biz-1' }, { id: 'gx', business_id: 'biz-2' }]
  state.tables.split_ious = [{ id: 'i1', group_id: 'gx', business_id: 'biz-2', status: 'pending', from_member_id: 'a', to_member_id: 'b', amount: 5 }]
})

import { POST } from './route'
import { call } from '@/app/api/pos/lr5-fake-db'

describe('A5 split-ious/simplify', () => {
  it('another business\'s group is refused and nothing is written', async () => {
    const res = await call(POST, jsonReq(U + '/split-ious/simplify', 'POST', { group_id: 'gx' }))
    expect(res.status).toBe(403)
    expect(state.writes).toHaveLength(0)
  })
  it('the caller\'s own group still simplifies', async () => {
    const res = await call(POST, jsonReq(U + '/split-ious/simplify', 'POST', { group_id: 'g1' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ before_count: 0, after_count: 0 })
  })
})
