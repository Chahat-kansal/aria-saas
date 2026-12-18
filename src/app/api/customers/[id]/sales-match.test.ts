import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 follow-up — /api/customers/[id] (GET) and /api/customers/[id]/ai-summary read
// pos_sales filtered on customer_email and selecting items_count. Live pos_sales has neither
// column, so both queries errored (sales always []). They also used neq('voided') (RULE 6) with no
// business scope. Both now use findCustomerSales: business-scoped, status = 'completed'.
//
// The fake pos_sales rejects unknown columns (as PostgREST does) and records every filter.
// MUTATION CHECK: restore either route's old `.or(customer_email...)` query — its test goes red.

const SALES_COLS = new Set(['id', 'total_amount', 'created_at', 'status', 'business_id', 'customer_id', 'customer_phone'])
const salesCalls: Array<Record<string, unknown>> = []
const posCustCalls: Array<Record<string, unknown>> = []
let aiContext = ''

vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/aria/briefing-invalidate', () => ({ markBriefingStale: vi.fn() }))
vi.mock('@/lib/aria/ai-telemetry', () => ({ trackAICall: (_m: unknown, fn: () => unknown) => fn() }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: async (a: { messages: Array<{ content: string }> }) => { aiContext = a.messages[0].content; return { content: [{ type: 'text', text: 'ok summary' }] } } }
  },
}))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => {
      const q: Record<string, unknown> = {}
      Object.assign(q, { select: () => q, eq: () => q,
        single: async () => ({ data: { id: 'b1', name: 'Sip', industry: 'cafe' }, error: null }),
        maybeSingle: async () => ({ data: { id: 'b1', name: 'Sip', industry: 'cafe' }, error: null }) })
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const f: Record<string, unknown> = {}
      let cols = ''
      let err: { message: string } | null = null
      const q: Record<string, unknown> = {}
      const rowsFor = () => {
        if (table === 'pos_customers') return []
        salesCalls.push({ ...f, cols })
        if (err) return null
        return [{ id: 's1', total_amount: 10, created_at: '2026-12-10T00:00:00Z', status: 'completed' }]
      }
      Object.assign(q, {
        select: (c: string) => {
          cols = c
          if (table === 'pos_sales') {
            const bad = c.split(',').map(s => s.trim()).filter(s => !SALES_COLS.has(s))
            if (bad.length) err = { message: `column pos_sales.${bad[0]} does not exist` }
          }
          return q
        },
        eq: (k: string, v: unknown) => { f[k] = v; return q },
        neq: (k: string, v: unknown) => { f['neq_' + k] = v; return q },
        in: (k: string, v: unknown) => { f[k] = v; return q },
        is: () => q,
        or: (s: string) => { f.or = s; if (s.includes('customer_email')) err = { message: 'column pos_sales.customer_email does not exist' }; return q },
        order: () => q,
        limit: (n: number) => { f.__limit = n; return q },
        // Thenable like a real PostgREST builder, so any chain order (old or new) resolves here.
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
          try { const d = rowsFor(); return Promise.resolve(res({ data: d, error: d ? null : err })) } catch (e) { return rej ? rej(e) : Promise.reject(e) }
        },
        maybeSingle: async () => table === 'pos_customers'
          ? (posCustCalls.push({ ...f }), f.__limit === 1 && !f.or
              ? { data: f.email === 'a@x.co' ? { loyalty_points: 42, rfm_recency_score: 1, rfm_frequency_score: 2, rfm_monetary_score: 3 } : null, error: null }
              : { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } })
          : ({ data: table === 'customers' ? { id: 'c1', business_id: 'b1', email: 'a@x.co', phone: null, name: 'Sam', total_spent: 10 } : null, error: null }),
        update: () => ({ eq: async () => ({ error: null }) }),
      })
      return q
    },
  },
}))

beforeEach(() => { salesCalls.length = 0; posCustCalls.length = 0; aiContext = '' })

function assertScoped() {
  expect(salesCalls.length).toBeGreaterThan(0)
  for (const c of salesCalls) {
    expect(c.business_id).toBe('b1')
    expect(c.status).toBe('completed')
    expect(c).not.toHaveProperty('neq_status')
    expect(String(c.or ?? '')).not.toContain('customer_email')
    expect(String(c.cols)).not.toContain('items_count')
  }
}

describe('customers/[id] sales lookups use real columns, completed only, business-scoped', () => {
  it('GET /api/customers/[id] returns the completed sales', async () => {
    const { GET } = await import('./route')
    const res = await (GET as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t/api/customers/c1'), { params: { id: 'c1' } })
    expect(res.status).toBe(200)
    const d = await res.json()
    expect(d.sales).toHaveLength(1)
    assertScoped()
  })
  it('POST /api/customers/[id]/ai-summary counts the real sales', async () => {
    const { POST } = await import('./ai-summary/route')
    const res = await (POST as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t/x', { method: 'POST' }), { params: { id: 'c1' } })
    expect(res.status).toBe(200)
    expect(aiContext).toContain('Recent purchases: 1')
    assertScoped()
  })

  // LIVE-REPAIR-3 — the loyalty lookup was a string-built .or() with no .limit(1). The fake
  // errors (like PostgREST on >1 row) unless it gets an exact .eq + .limit(1) and no .or().
  // MUTATION CHECK: restore the old `.or(parts.join(','))...maybeSingle()` block — this goes red.
  it('GET loyalty lookup uses exact .eq + .limit(1), no .or()', async () => {
    const { GET } = await import('./route')
    const res = await (GET as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t/api/customers/c1'), { params: { id: 'c1' } })
    expect(res.status).toBe(200)
    const d = await res.json()
    expect(d.customer.loyalty_points).toBe(42)
    expect(posCustCalls.length).toBeGreaterThan(0)
    for (const c of posCustCalls) { expect(c.or).toBeUndefined(); expect(c.__limit).toBe(1); expect(c.business_id).toBe('b1') }
  })
})
