import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, writesTo } from '@/app/api/pos/lr5-fake-db'

// LIVE-REPAIR-5 A4 — PATCH (service role) wrote every body key but id, and ignored the update error.
// MUTATION CHECK: replace the allow-list loop with `Object.assign(update, rest)` (first test red) or drop the error check (second red).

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

describe('A4 pos/eod-markdown PATCH', () => {
  it('an attack body never reaches the write; the real caller body does', async () => {
    const res = await call(PATCH, jsonReq(U + '/eod-markdown', 'PATCH', { id: 'r1', is_active: false, business_id: 'evil', created_at: 'x' }))
    expect(res.status).toBe(200)
    expect(writesTo('pos_eod_markdown_rules', 'update')[0].payload).toEqual({ is_active: false })
  })
  it('an update error is reported, not swallowed', async () => {
    state.errors['pos_eod_markdown_rules:update'] = { message: 'boom' }
    const res = await call(PATCH, jsonReq(U + '/eod-markdown', 'PATCH', { id: 'r1', is_active: true }))
    expect(res.status).toBe(500)
  })
})
