import { describe, it, expect, vi } from 'vitest'
import { normalizeImportStatus } from './import-status'

// FIX-ROUND-3B Phase 1 — /pos/import crashed on every load (phone audit second pass, N1):
// the page read `status.lightspeed.connected` but /api/integrations/status returns
// `lightspeed_x`. These tests drive the REAL route handler (its Supabase reads faked) so the
// payload under test is the shape the route actually emits, not a hand-written copy of it.
//
// MUTATION CHECK: in import-status.ts change `r.lightspeed_x ?? r.lightspeed` to `r.lightspeed`
// — "reads the real route shape" goes red (connected becomes false).

let connected = true

vi.mock('@/lib/api/with-error-capture', () => ({
  withBusinessContext: (_n: string, fn: (req: unknown, ctx: unknown, biz: unknown) => unknown) =>
    (req: unknown) => fn(req, {}, { supabase: fakeClient(), userId: 'u1', businessId: 'b1' }),
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient() }))
vi.mock('@/lib/integrations/kounta', () => ({ isKountaConfigured: () => false }))

function fakeClient() {
  return {
    from: (table: string) => {
      const filters: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      q.select = (_c: string, opts?: { head?: boolean }) => {
        if (opts?.head) {
          const cq: Record<string, unknown> = {}
          cq.eq = (k: string, v: unknown) => { filters[k] = v; return filters.source ? Promise.resolve({ count: 7, error: null }) : cq }
          return cq
        }
        return q
      }
      q.eq = (k: string, v: unknown) => { filters[k] = v; return q }
      q.maybeSingle = async () => {
        if (!connected) return { data: null, error: null }
        if (table === 'lightspeed_connections' && filters.integration_type === 'x_series') {
          return { data: { sync_status: 'active', last_synced_at: '2026-12-19T00:00:00Z', domain_prefix: 'mystore', sync_error: null, connected_at: 'x' }, error: null }
        }
        if (table === 'pos_oauth_integrations') return { data: { sync_status: 'connected', last_synced_at: null }, error: null }
        if (table === 'shopify_connections') return { data: { sync_status: 'active', shop_name: 'Shop', store_url: 's.myshopify.com', last_synced_at: null }, error: null }
        return { data: null, error: null }
      }
      return q
    },
  }
}

async function routePayload(): Promise<unknown> {
  const { GET } = await import('@/app/api/integrations/status/route')
  const res = await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://x/api/integrations/status'))
  return res.json()
}

describe('normalizeImportStatus — /pos/import reads the real /api/integrations/status shape', () => {
  it('the route emits lightspeed_x, not lightspeed (the shape that crashed the page)', async () => {
    connected = true
    const raw = await routePayload() as Record<string, unknown>
    expect(raw).toHaveProperty('lightspeed_x')
    expect(raw).not.toHaveProperty('lightspeed')
    // The old page's read, verbatim — this is the TypeError the owner saw.
    expect(() => (raw as { lightspeed: { connected: boolean } }).lightspeed.connected).toThrow(TypeError)
  })

  it('reads the real route shape: Lightspeed connected, store id from domain_prefix', async () => {
    connected = true
    const s = normalizeImportStatus(await routePayload())
    expect(s.lightspeed.connected).toBe(true)
    expect(s.lightspeed.account_id).toBe('mystore')
    expect(s.lightspeed.product_count).toBe(7)
    expect(s.square.connected).toBe(true)
    expect(s.shopify.connected).toBe(true)
    expect(s.shopify.shop_name).toBe('Shop')
  })

  it('a brand-new business (nothing connected) normalises without throwing', async () => {
    connected = false
    delete process.env.SHOPFRONT_CLIENT_ID
    const s = normalizeImportStatus(await routePayload())
    // FIX-ROUND-8 P1: the payload now also carries `shopfront.available` (additive), so the normalised
    // shape gained `shopfrontAvailable`. Assertion rewritten to the new shape, not removed.
    expect(s).toEqual({ square: { connected: false }, shopify: { connected: false }, lightspeed: { connected: false }, shopfrontAvailable: false })
  })

  it.each([null, undefined, 'oops', [], { error: 'Unauthorized' }, { square: null, lightspeed_x: 5 }])(
    'tolerates a malformed body (%j) as "not connected"', (raw) => {
      const s = normalizeImportStatus(raw)
      expect(s.square.connected).toBe(false)
      expect(s.shopify.connected).toBe(false)
      expect(s.lightspeed.connected).toBe(false)
    })
})

// FIX-ROUND-8 P1 (phone audit 6, W1) — /pos/import said "RECOMMENDED · one click · Everything transfers
// automatically" on a deployment where Shopfront cannot connect. The route now says whether it can (a
// boolean derived from SHOPFRONT_CLIENT_ID — never the value) and the card reads it.
// MUTATION CHECK: in shopfront-config.ts return `true` unconditionally — "unset → not available" goes red.
describe('Shopfront availability flag (audit 6 W1)', () => {
  it('unset SHOPFRONT_CLIENT_ID → the route says not available, and the card gets false', async () => {
    connected = false
    const prev = process.env.SHOPFRONT_CLIENT_ID
    delete process.env.SHOPFRONT_CLIENT_ID
    try {
      const raw = await routePayload() as Record<string, unknown>
      expect(raw.shopfront).toEqual({ available: false })
      expect(normalizeImportStatus(raw).shopfrontAvailable).toBe(false)
    } finally { if (prev !== undefined) process.env.SHOPFRONT_CLIENT_ID = prev }
  })

  it('configured → available, and the payload never carries the client id itself', async () => {
    connected = false
    const prev = process.env.SHOPFRONT_CLIENT_ID
    process.env.SHOPFRONT_CLIENT_ID = 'sf-secret-client-id-xyz'
    try {
      const raw = await routePayload()
      expect(normalizeImportStatus(raw).shopfrontAvailable).toBe(true)
      expect(JSON.stringify(raw)).not.toContain('sf-secret-client-id-xyz')
    } finally { if (prev === undefined) delete process.env.SHOPFRONT_CLIENT_ID; else process.env.SHOPFRONT_CLIENT_ID = prev }
  })

  it.each([null, {}, { shopfront: null }, { shopfront: { available: 'yes' } }])(
    'an older or malformed body (%j) → null (unknown), so the card makes no claim', (raw) => {
      expect(normalizeImportStatus(raw).shopfrontAvailable).toBeNull()
    })
})
