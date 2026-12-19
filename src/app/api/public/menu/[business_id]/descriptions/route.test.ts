import { describe, it, expect, vi } from 'vitest'

// FIX-SAFETY-1 PHASE 7 — generated menu descriptions become PUBLIC product copy: a dietary claim or
// a price in one is not written.

const writes: Array<{ id: string; description: string }> = []
vi.mock('@/lib/aria/resolve-business', () => ({ resolveBusinessId: async () => 'biz-1' }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }) }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (t: string) => {
      const f: Record<string, string> = {}
      let pending: { description: string } | null = null
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'or', 'limit']) q[m] = () => q
      q.eq = (c: string, v: string) => { f[c] = v; return q }
      q.update = (row: { description: string }) => { pending = row; return q }
      q.maybeSingle = async () => ({ data: { id: 'biz-1' }, error: null })
      q.then = (res: (v: unknown) => unknown) => {
        if (pending) { writes.push({ id: f.id, description: pending.description }); return Promise.resolve({ error: null }).then(res) }
        return Promise.resolve(t === 'pos_products' ? { data: [{ id: 'a', name: 'Brownie', price: 5 }, { id: 'b', name: 'Latte', price: 5 }, { id: 'c', name: 'Toast', price: 6 }], error: null } : { data: null, error: null }).then(res)
      }
      return q
    },
  },
}))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class { messages = { create: async () => ({ content: [{ type: 'text', text: JSON.stringify([
    { id: 'a', description: 'Fudgy, gluten-free and rich' },
    { id: 'b', description: 'Smooth espresso with silky milk' },
    { id: 'c', description: 'Thick-cut sourdough, only $6' },
  ]) }] }) } },
}))

describe('POST /api/public/menu/[business_id]/descriptions — RULE 6', () => {
  it('writes ordinary copy, withholds a dietary claim and a price', async () => {
    const { POST } = await import('./route')
    const res = await POST(new Request('http://x', { method: 'POST' }), { params: { business_id: 'biz-1' } })
    expect(await res.json()).toEqual({ updated: 1, withheld: 2 })
    expect(writes).toEqual([{ id: 'b', description: 'Smooth espresso with silky milk' }])
  })
})
