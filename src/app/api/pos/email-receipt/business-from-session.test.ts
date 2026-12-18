import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 B1 — the POS terminal posts {sale_id, email} with no business_id, and the route
// used to 400 every time, so terminal receipt emails never sent. The route now resolves the
// business from the session (getBid) when business_id is absent; ownership + sale scoping hold.
//
// MUTATION CHECK: restore `const { sale_id, email, business_id } = parsed.data` — the first test
// goes red (400).

const saleScopes: string[] = []
let ownsBusiness = true

vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'o@x.co' } }, error: null }) },
    from: (table: string) => {
      const eqs: Record<string, unknown> = {}
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (k: string, v: unknown) => { eqs[k] = v; return q },
        insert: async () => ({ error: null }),
        maybeSingle: async () => {
          if (table === 'businesses') return { data: ownsBusiness && eqs.id === 'b1' ? { id: 'b1', name: 'Sip' } : null, error: null }
          if (table === 'pos_sales') {
            saleScopes.push(String(eqs.business_id))
            return { data: eqs.business_id === 'b1' ? { id: 's1', created_at: '2026-12-18T00:00:00Z', total_amount: 5, tax_amount: 0.45, pos_sale_items: [] } : null, error: null }
          }
          return { data: null, error: null }
        },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

const call = async (body: unknown) => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://t/api/pos/email-receipt', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}

beforeEach(() => {
  saleScopes.length = 0
  ownsBusiness = true
  process.env.RESEND_API_KEY = 'k'
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
})

describe('email-receipt resolves the business from the session', () => {
  it('terminal body {sale_id, email} sends, scoped to the session business', async () => {
    const res = await call({ sale_id: '11111111-1111-4111-8111-111111111111', email: 'c@x.co' })
    expect(res.status).toBe(200)
    expect(saleScopes).toEqual(['b1'])
  })

  it('still 403s when the session business is not owned by the user', async () => {
    ownsBusiness = false
    const res = await call({ sale_id: '11111111-1111-4111-8111-111111111111', email: 'c@x.co' })
    expect(res.status).toBe(403)
  })
})
