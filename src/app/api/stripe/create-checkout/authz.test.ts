import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// FIX-AUTHZ-SWEEP-1 P5 — additional-business checkout put the caller's business_id into Stripe
// metadata without checking it whenever the caller already had a Stripe customer; stripe/webhook then
// upserts business_subscriptions for that id. A foreign id must be refused before any Stripe call.
//
// MUTATION CHECK: delete the `if (business_id) { ... }` ownership block → "foreign" goes red
// (checkout session created with the victim's id in metadata).

const OWN = '11111111-1111-4111-8111-111111111111'
const FOREIGN = '22222222-2222-4222-8222-222222222222'
const sessionsCreate = vi.fn(async (_a: unknown) => ({ url: 'https://checkout.example/s' }))

vi.mock('stripe', () => ({
  default: class {
    customers = { create: async () => ({ id: 'cus_new' }) }
    checkout = { sessions: { create: (a: unknown) => sessionsCreate(a) } }
  },
}))
vi.mock('@/lib/stripe', () => ({ getPriceId: () => 'price_x' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'o@x.co' } }, error: null }) },
    from: () => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      const done = async () => {
        if (f.id !== undefined) return { data: f.id === OWN && f.user_id === 'u1' ? { id: OWN, email: null, name: 'Mine' } : null, error: null }
        return { data: { stripe_customer_id: 'cus_existing', email: null, name: 'Mine' }, error: null }
      }
      Object.assign(q, {
        select: () => q, not: () => q, limit: () => q, update: () => q,
        eq: (k: string, v: unknown) => { f[k] = v; return q },
        maybeSingle: done, single: done,
      })
      return q
    },
  }),
}))

const saved: Record<string, string | undefined> = {}
beforeEach(() => {
  sessionsCreate.mockClear()
  for (const k of ['STRIPE_SECRET_KEY', 'STRIPE_ADDITIONAL_BUSINESS_PRICE_ID']) saved[k] = process.env[k]
  process.env.STRIPE_SECRET_KEY = 'sk_test_unit'
  process.env.STRIPE_ADDITIONAL_BUSINESS_PRICE_ID = 'price_additional'
})
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
})

type H = (r: Request) => Promise<Response>
const req = (business_id: string) => new Request('http://t/x', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ type: 'additional_business', business_id }),
})

describe('stripe/create-checkout additional_business', () => {
  it('foreign business_id → 404, no checkout session', async () => {
    const { POST } = await import('./route')
    const res = await (POST as H)(req(FOREIGN))
    expect(res.status).toBe(404)
    expect(sessionsCreate).not.toHaveBeenCalled()
  })
  it('own business_id → checkout session with that id in metadata', async () => {
    const { POST } = await import('./route')
    const res = await (POST as H)(req(OWN))
    expect(res.status).toBe(200)
    expect(sessionsCreate).toHaveBeenCalledTimes(1)
    expect((sessionsCreate.mock.calls[0][0] as { metadata: { business_id: string } }).metadata.business_id).toBe(OWN)
  })
})
