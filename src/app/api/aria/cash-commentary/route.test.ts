import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-SWEEP-A P1 — /api/aria/cash-commentary must not run (or bill a model call) for a business the
// caller does not own. Before this, any signed-in user could pass any business_id.

const state = { owned: true, ownErr: null as null | { message: string }, modelCalls: 0, filters: [] as Array<[string, unknown]> }

function chain(): unknown {
  const self: Record<string, unknown> = {}
  for (const m of ['select', 'limit']) self[m] = () => self
  self.eq = (col: string, v: unknown) => { state.filters.push([col, v]); return self }
  self.maybeSingle = () => Promise.resolve(state.ownErr
    ? { data: null, error: state.ownErr }
    : { data: state.owned ? { id: 'biz-1' } : null, error: null })
  return self
}
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: () => chain(),
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, h: unknown) => h }))
vi.mock('@/lib/aria/ai-telemetry', () => ({
  trackAICall: async (_m: unknown, fn: () => Promise<unknown>) => { state.modelCalls++; return fn() },
}))
vi.mock('@/lib/aria/ground-guard', () => ({ guardOutput: async (t: string) => ({ text: t }) }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class { messages = { create: async () => ({ content: [{ type: 'text', text: 'Cash is fine for the next fortnight, keep an eye on rent.' }] }) } },
}))

const post = async (business_id: string) => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://x/api/aria/cash-commentary', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ business_id, burn_rate: -10, runway_days: 30, lowest_point: 100 }),
  }))
}

beforeEach(() => { state.owned = true; state.ownErr = null; state.modelCalls = 0; state.filters = [] })

describe('POST /api/aria/cash-commentary — owned business only', () => {
  it('404s for a business the caller does not own, and never calls the model', async () => {
    state.owned = false
    const res = await post('someone-elses-biz')
    expect(res.status).toBe(404)
    expect(state.modelCalls).toBe(0)
  })

  it('checks ownership by business id AND the caller', async () => {
    await post('biz-1')
    expect(state.filters).toContainEqual(['id', 'biz-1'])
    expect(state.filters).toContainEqual(['user_id', 'user-1'])
  })

  it('surfaces a failed ownership read instead of treating it as owned', async () => {
    state.ownErr = { message: 'boom' }
    const res = await post('biz-1')
    expect(res.status).toBe(500)
    expect(state.modelCalls).toBe(0)
  })

  it('answers for the owner', async () => {
    const res = await post('biz-1')
    expect(res.status).toBe(200)
    expect((await res.json()).commentary).toContain('Cash')
    expect(state.modelCalls).toBe(1)
  })
})
