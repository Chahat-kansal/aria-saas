// OWNER-ONLY — linking outside accounts and the prepaid bonus are the owner's. Through the real routes, as the owner and as a manager.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ user: 'owner', writes: [] as Array<{ table: string; row: Record<string, unknown> }> }))
function from(table: string) {
  let hit: Record<string, unknown>[] = ({ businesses: [{ id: 'b1', user_id: 'owner', is_active: true }], user_active_business: [{ user_id: 'owner', business_id: 'b1' }, { user_id: 'mia', business_id: 'b1' }], pos_users: [{ id: 'p', business_id: 'b1', auth_user_id: 'mia', role: 'manager', permissions: { can_view_reports: true }, is_active: true }] } as Record<string, Record<string, unknown>[]>)[table] ?? [{ id: 'row', business_id: 'b1' }]
  const q: any = { select: () => q, order: () => q, limit: () => q, in: () => q, eq: (k: string, v: unknown) => { hit = hit.filter(r => !(k in r) || r[k] === v); return q }, or: (s: string) => { hit = hit.filter(r => s.includes(String(r.auth_user_id))); return q },
    upsert: (row: Record<string, unknown>) => { h.writes.push({ table, row }); return q }, update: (row: Record<string, unknown>) => { h.writes.push({ table, row }); return q }, insert: (row: Record<string, unknown>) => { h.writes.push({ table, row }); return q },
    maybeSingle: async () => ({ data: hit[0] ?? null, error: null }), single: async () => ({ data: hit[0] ?? null, error: null }), then: (ok: any) => Promise.resolve({ data: hit, error: null }).then(ok) }
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from, auth: { getUser: async () => ({ data: { user: { id: h.user } }, error: null }) } }) }))
vi.mock('@/lib/loyalty/preload', () => ({ readPreloadConfig: async () => ({ enabled: true, amounts: [20], bonusThreshold: 50, bonusAmount: 5 }), getPreloadState: async () => ({}), spendPreload: async () => 15 }))

beforeEach(() => { h.user = 'owner'; h.writes = []; for (const [k, v] of Object.entries({ SQUARE_APPLICATION_ID: 'sq', SHOPIFY_API_KEY: 'k', SHOPIFY_CLIENT_ID: 'k', LIGHTSPEED_X_CLIENT_ID: 'k', KOUNTA_CLIENT_ID: 'k', KOUNTA_ENABLED: 'true', SLACK_CLIENT_ID: 'k', XERO_CLIENT_ID: 'k', NEXT_PUBLIC_APP_URL: 'https://x.test', ARIA_MASTER_ENCRYPTION_KEY: 'a'.repeat(64) })) vi.stubEnv(k, v) })
const ask = (url: string, method = 'GET', body?: unknown) => { const u = new URL('https://x.test' + url); const r = new Request(u, { method, ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }); return Object.assign(r, { nextUrl: u }) as any }
const REFUSED = 'only_the_owner_can_connect_accounts'

describe('connecting an outside account', () => {
  it.each([['square', ''], ['shopify', '?shop=a.myshopify.com'], ['lightspeed-x', '?domain=shop'], ['kounta', ''], ['slack', '?business_id=b1'], ['xero', '?business_id=b1']])('%s: a manager is sent back with the reason and nothing is saved', async (name, q) => {
    const { GET } = await import(`../../app/api/integrations/${name}/connect/route.ts`)
    h.user = 'mia'; const r = await GET(ask(`/api/integrations/${name}/connect${q}`), { params: {} })
    if (name === 'kounta' && r.status === 503) return // not switched on anywhere yet: nobody gets past the first line
    expect(r.headers.get('location')).toContain(REFUSED); expect(h.writes).toEqual([])
    h.user = 'owner'; expect((await GET(ask(`/api/integrations/${name}/connect${q}`), { params: {} })).headers.get('location') ?? '').not.toContain(REFUSED)
  })
})
describe('delivery apps and prepaid credit', () => {
  it('a manager runs the orders and cannot change the account', async () => {
    const { PATCH, POST } = await import('@/app/api/delivery/connections/route'); h.user = 'mia'
    expect((await POST(ask('/x', 'POST', { platform: 'ubereats', store_id: 's' }), {} as any)).status).toBe(403)
    for (const k of ['store_id', 'status', 'commission_rate']) expect((await PATCH(ask('/x', 'PATCH', { id: 'c', [k]: k === 'commission_rate' ? 1 : 'x' }), {} as any)).status).toBe(403)
    expect(h.writes).toEqual([]); expect((await PATCH(ask('/x', 'PATCH', { id: 'row', auto_accept: true }), {} as any)).status).toBe(200)
    h.user = 'owner'; expect((await POST(ask('/x', 'POST', { platform: 'ubereats', store_id: 's' }), {} as any)).status).toBe(200)
  })
  it('only the owner sets the free credit; the till can still take a prepaid payment', async () => {
    const { POST } = await import('@/app/api/loyalty/preload/route'); h.user = 'mia'
    expect((await POST(ask('/x', 'POST', { bonus_amount: 500 }), {} as any)).status).toBe(403); expect(h.writes).toEqual([])
    const spend = await import('@/app/api/loyalty/preload/spend/route'); expect((await spend.POST(ask('/x', 'POST', { customer_id: 'row', amount: 5 }), {} as any)).status).toBe(200)
    h.user = 'owner'; expect((await POST(ask('/x', 'POST', { bonus_amount: 5 }), {} as any)).status).toBe(200); expect(h.writes[0].row).toMatchObject({ preload_bonus_amount: 5 })
  })
})
