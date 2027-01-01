/** Only the business's own owner changes the business. The row is written with the service role, so nothing else would stop a till login. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
const st = vi.hoisted(() => ({ owner: { ok: true, user_id: 'u1', business_id: 'b1' } as Record<string, unknown>, writes: [] as unknown[] }))
vi.mock('@/lib/staff/owner-only', () => ({ requireOwner: async () => st.owner }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({}) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => ({ update: (v: unknown) => ({ eq: async (_c: string, id: string) => { st.writes.push([t, v, id]); return { error: null } } }) }) } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
import { PATCH } from './route'
const send = () => (PATCH as (r: Request) => Promise<Response>)(new Request('http://x/api/settings/business', { method: 'PATCH', body: JSON.stringify({ name: 'New' }), headers: { 'content-type': 'application/json' } }))
beforeEach(() => { st.writes.length = 0 })
describe('who may change the business', () => {
  it('the owner can, and only their own', async () => { st.owner = { ok: true, user_id: 'u1', business_id: 'b1' }; expect((await send()).status).toBe(200); expect(st.writes).toEqual([['businesses', { name: 'New' }, 'b1']]) })
  it('a till login cannot, and nothing is written', async () => { st.owner = { ok: false, status: 403, error: 'Only the owner can do this.' }; expect((await send()).status).toBe(403); expect(st.writes).toEqual([]) })
})
