import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-5 B6 — pos/outlets page sends {is_active} and {is_default:true}; the PATCH used to drop
// both (update({})), so Activate/Deactivate and Set default did nothing. is_default=true now clears
// the business's previous default first, scoped by business_id, with its error checked.
//
// MUTATION CHECK: remove 'is_active','is_default' from SAFE — tests 1 and 2 go red; remove the
// clear-previous-default block — test 2 goes red.

type Call = { values: Record<string, unknown>; filters: Array<[string, string, unknown]> }
const updates: Call[] = []
let clearError: { message: string } | null = null

function makeSupabase() {
  return {
    from: () => ({
      update: (values: Record<string, unknown>) => {
        const call: Call = { values, filters: [] }
        updates.push(call)
        const q: Record<string, unknown> = {
          eq: (k: string, v: unknown) => { call.filters.push(['eq', k, v]); return q },
          neq: (k: string, v: unknown) => { call.filters.push(['neq', k, v]); return q },
          then: (res: (v: unknown) => unknown) => res({ error: call.filters.some(f => f[0] === 'neq') ? clearError : null }),
        }
        return q
      },
    }),
  }
}

vi.mock('@/lib/api/with-error-capture', () => ({
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: makeSupabase(), userId: 'u1', businessId: 'b1' }),
  withErrorCapture: (_n: string, fn: unknown) => fn,
}))

const patch = async (body: unknown) => {
  const { PATCH } = await import('./route')
  return (PATCH as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://t/api/pos/outlets/o2', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), { params: { id: 'o2' } })
}

beforeEach(() => { updates.length = 0; clearError = null })

describe('outlets/[id] PATCH stores is_active and is_default', () => {
  it('stores is_active', async () => {
    const res = await patch({ is_active: false })
    expect(res.status).toBe(200)
    expect(updates.at(-1)?.values).toEqual({ is_active: false })
  })

  it('is_default=true clears the old default for this business first, then sets it', async () => {
    const res = await patch({ is_default: true })
    expect(res.status).toBe(200)
    expect(updates).toHaveLength(2)
    expect(updates[0].values).toEqual({ is_default: false })
    expect(updates[0].filters).toContainEqual(['eq', 'business_id', 'b1'])
    expect(updates[0].filters).toContainEqual(['neq', 'id', 'o2'])
    expect(updates[1].values).toEqual({ is_default: true })
    expect(updates[1].filters).toContainEqual(['eq', 'business_id', 'b1'])
  })

  it('a failed clear returns 500 and does not set the new default', async () => {
    clearError = { message: 'boom' }
    const res = await patch({ is_default: true })
    expect(res.status).toBe(500)
    expect(updates).toHaveLength(1)
  })
})
