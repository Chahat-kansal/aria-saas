import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeTestDb, type TestDb } from '@/lib/aria/proactive/test-db'
// M148 — labels with an end date on a customer: only the shop's owner or manager, ended and never deleted.
const h = vi.hoisted(() => ({ db: null as unknown as TestDb, user: 'owner' }))
// The shared fake has no .or(); the expiry rule is the only one used here.
const withOr = (q: Record<string, unknown>): unknown => { q.or = (s: string) => { const at = s.split('expires_at.gt.')[1]; const all = h.db.tables.pos_tags; h.db.tables.pos_tags = all.filter(r => r.expires_at == null || String(r.expires_at) > at); const back = () => { h.db.tables.pos_tags = all }; const then = q.then as (a: unknown, b: unknown) => unknown; q.then = (a: unknown, b: unknown) => { const r = then.call(q, a, b); back(); return r }; return q }; return q }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => withOr(h.db.from(t) as Record<string, unknown>) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: h.user } } }) } }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
const { GET, POST, DELETE } = await import('./route')
const C = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222', L = '33333333-3333-4333-8333-333333333333'
const ctx = (id = C) => ({ params: { id } })
const post = (b: object, id = C) => POST(new Request('http://x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }), ctx(id))
beforeEach(() => { h.user = 'owner'; h.db = makeTestDb({ businesses: [{ id: 'b1', user_id: 'owner' }], pos_users: [{ business_id: 'b1', auth_user_id: 'till', role: 'cashier', is_active: true }], customers: [{ id: C, business_id: 'b1' }, { id: OTHER, business_id: 'b2' }], pos_customers: [], pos_tags: [] }) })
describe('customer labels', () => {
  it('kept to the end of its last day on the shop’s clock, then ended and still on record', async () => {
    expect((await post({ name: 'Trial account', until: '2099-03-31' })).status).toBe(200)
    expect(h.db.tables.pos_tags[0]).toMatchObject({ business_id: 'b1', subject_type: 'customer', subject_id: C, source: 'owner' }); expect(String(h.db.tables.pos_tags[0].expires_at)).toMatch(/^2099-03-31T12:59/)
    h.db.tables.pos_tags[0].id = L
    expect((await DELETE(new Request('http://x?label=' + L), ctx())).status).toBe(200)
    const j = await (await GET(new Request('http://x'), ctx())).json()
    expect(j.labels).toEqual([]); expect(j.past.map((l: { name: string }) => l.name)).toEqual(['Trial account'])
  })
  it('a cashier, another shop’s customer, a past date and an empty name are refused', async () => {
    expect((await post({ name: 'x' }, OTHER)).status).toBe(404); expect((await post({ name: 'x', until: '2020-01-01' })).status).toBe(400); expect((await post({ name: ' ' })).status).toBe(400)
    h.user = 'till'; expect((await post({ name: 'x' })).status).toBe(404); expect((await GET(new Request('http://x'), ctx())).status).toBe(404)
    expect(h.db.tables.pos_tags).toEqual([])
  })
})
