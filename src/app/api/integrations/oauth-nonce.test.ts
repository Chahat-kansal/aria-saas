import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// FIX-SECURITY-LEFTOVERS-1 P6 — shopify / kounta / lightspeed-x connect stored
// `${bid}:${Date.now()}` as the OAuth state nonce. Their callbacks have no session check; the stored
// nonce match IS the binding. Business ids are public and a millisecond timestamp is guessable, so
// the nonce must be unguessable. With the clock FROZEN, two connects must still mint different
// nonces, each with 192 random bits, and the callbacks' `state.split(':')` parsing must still work.
//
// MUTATION CHECK: put `Date.now()` back in any of the three → its cases go red (frozen clock →
// identical, non-hex suffix).

const BID = '11111111-1111-4111-8111-111111111111'
const upserts: Array<Record<string, unknown>> = []

// Which shop this is has its own tests (src/lib/auth/shop-wall.test.ts).
// Whether they are the owner has its own tests (src/lib/access/owner-only.test.ts).
vi.mock('@/lib/access/membership', () => ({ isShopOwner: async () => true, ACCOUNTS_OWNER_ONLY: '/x' }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => BID, userCanUseBusiness: async () => true }))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => {
      const q: Record<string, unknown> = {}
      Object.assign(q, { select: () => q, eq: () => q, limit: () => q, maybeSingle: async () => ({ data: { business_id: BID, id: BID }, error: null }) })
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: () => ({ upsert: async (row: Record<string, unknown>) => { upserts.push(row); return { error: null } } }) },
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/integrations/shopify', () => ({ getShopifyOAuthUrl: (_s: string, st: string) => 'https://shop.test/auth?state=' + encodeURIComponent(st) }))
vi.mock('@/lib/integrations/kounta', () => ({ isKountaConfigured: () => true, getKountaOAuthUrl: (st: string) => 'https://kounta.test/auth?state=' + encodeURIComponent(st) }))
vi.mock('@/lib/integrations/lightspeed-x', () => ({ getLightspeedXOAuthUrl: (_d: string, st: string) => 'https://ls.test/auth?state=' + encodeURIComponent(st) }))

beforeEach(() => { upserts.length = 0; vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000) })
afterEach(() => { vi.restoreAllMocks() })

type H = (r: Request) => Promise<Response>
const ROUTES: Array<[string, () => Promise<{ GET: unknown }>, string, number]> = [
  // [name, loader, query, index of the random part after split(':')]
  ['shopify', () => import('./shopify/connect/route'), '?shop=demo.myshopify.com', 1],
  ['kounta', () => import('./kounta/connect/route'), '', 1],
  ['lightspeed-x', () => import('./lightspeed-x/connect/route'), '?domain=demo', 2],
]

async function mint(load: () => Promise<{ GET: unknown }>, qs: string): Promise<string> {
  const { GET } = await load()
  const res = await (GET as H)(new Request('http://t/x' + qs))
  const state = new URL(res.headers.get('location') ?? 'http://none').searchParams.get('state') ?? ''
  expect(upserts.at(-1)?.auth_state_token).toBe(state) // the callback matches against exactly this
  return state
}

describe('integration connect routes mint an unguessable state nonce', () => {
  for (const [name, load, qs, idx] of ROUTES) {
    it(`${name}: same millisecond, two connects → two different nonces`, async () => {
      const a = await mint(load, qs)
      const b = await mint(load, qs)
      expect(a).not.toBe(b)
    })
    it(`${name}: nonce part is 192 random bits and the callback parse still yields the business`, async () => {
      const s = await mint(load, qs)
      const parts = s.split(':')
      expect(parts[0]).toBe(BID)
      expect(parts[idx]).toMatch(/^[0-9a-f]{48}$/)
      expect(s).not.toContain(String(Date.now()))
    })
  }
})
