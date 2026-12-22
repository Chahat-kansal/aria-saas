/** POS-1 — cancelling a split bill keeps the record, marked voided, and refuses once a share is paid. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (t: string) => h.db.client.from(t), auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }) }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
import { POST } from './route'
const cancel = async () => { const r = await (POST as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://x', { method: 'POST' }), { params: { sale_id: 's1' } }); return r.status }
beforeEach(() => { h.db = memoryDb({ businesses: [{ id: 'b1', user_id: 'u1' }], pos_sales: [{ id: 's1', business_id: 'b1', status: 'draft' }], pos_split_payments: [] }) })
describe('cancelling a split bill', () => {
  it('voids it; the row stays', async () => {
    expect(await cancel()).toBe(200)
    expect(h.db.tables.pos_sales).toMatchObject([{ id: 's1', status: 'voided', void_reason: 'Split bill cancelled' }])
  })
  it('is refused once anyone has paid', async () => {
    h.db.tables.pos_split_payments = [{ id: 'p', sale_id: 's1' }]
    expect(await cancel()).toBe(409); expect(h.db.tables.pos_sales[0].status).toBe('draft')
  })
  it('says so when it could not be saved', async () => { h.db.failNext['pos_sales.update'] = 'boom'; expect(await cancel()).toBe(500) })
})
