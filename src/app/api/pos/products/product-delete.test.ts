/** POS-1 — deleting a product: the database refuses a real delete, so it is hidden and its sales keep it. */
import { beforeEach, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (t: string) => h.db.client.from(t), auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }) }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f, setSentryContext: () => {} }))
import { DELETE as byQuery } from './route'
import { DELETE as byPath } from './[id]/route'

const ID = '11111111-1111-4111-8111-111111111111'
beforeEach(() => { h.db = memoryDb({ user_active_business: [{ user_id: 'u1', business_id: 'b1' }], pos_products: [{ id: ID, business_id: 'b1', is_active: true, deleted_at: null }] }) })
it('both ways hide it, and another shop\'s product is not found', async () => {
  for (const go of [() => (byQuery as unknown as (r: Request) => Promise<Response>)(new Request('http://t/x?id=' + ID)), () => (byPath as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t/x'), { params: Promise.resolve({ id: ID }) })]) {
    h.db.tables.pos_products[0] = { id: ID, business_id: 'b1', is_active: true, deleted_at: null }
    expect((await go()).status).toBe(200)
    expect(h.db.tables.pos_products).toHaveLength(1); expect(h.db.tables.pos_products[0]).toMatchObject({ is_active: false, deleted_at: expect.any(String) })
    h.db.tables.pos_products[0].business_id = 'b2'; expect((await go()).status).toBe(404)
  }
})
