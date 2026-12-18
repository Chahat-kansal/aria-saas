import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 B7 — the surcharging settings page's Delete calls DELETE /api/pos/surcharge-rules
// {id}. DELETE must be exported, scoped to the caller's business, and must surface a failed delete
// (it used to discard the error and always return ok:true).
//
// MUTATION CHECK: drop `export const DELETE` → test 1 red; restore the unchecked
// `await supabase...delete()` + `return ok` → test 2 red.

const deletes: Array<Array<[string, unknown]>> = []
let delError: { message: string } | null = null

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: (table: string) => {
      if (table === 'pos_surcharge_rules') {
        return {
          delete: () => {
            const f: Array<[string, unknown]> = []
            deletes.push(f)
            const q: Record<string, unknown> = {
              eq: (k: string, v: unknown) => { f.push([k, v]); return q },
              then: (res: (v: unknown) => unknown) => res({ error: delError }),
            }
            return q
          },
        }
      }
      const q: Record<string, unknown> = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { business_id: 'b1' }, error: null }) }
      return q
    },
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: unknown) => fn,
}))

const del = async (body: unknown) => {
  const mod = await import('./route') as Record<string, unknown>
  expect(typeof mod.DELETE).toBe('function')
  return (mod.DELETE as (r: Request) => Promise<Response>)(new Request('http://t/api/pos/surcharge-rules', {
    method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}

beforeEach(() => { deletes.length = 0; delError = null })

describe('surcharge-rules DELETE', () => {
  it('is exported and deletes the rule scoped to the caller business', async () => {
    const res = await del({ id: 'r1' })
    expect(res.status).toBe(200)
    expect(deletes[0]).toEqual([['id', 'r1'], ['business_id', 'b1']])
  })

  it('surfaces a failed delete instead of ok:true', async () => {
    delError = { message: 'fk violation' }
    const res = await del({ id: 'r1' })
    expect(res.status).toBe(500)
  })

  it('400s without an id', async () => {
    const res = await del({})
    expect(res.status).toBe(400)
    expect(deletes).toHaveLength(0)
  })
})
