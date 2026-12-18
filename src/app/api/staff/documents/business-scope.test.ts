import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 A5 — the document is always filed under the verified staff member's business,
// never a business_id the body supplies.
// MUTATION CHECK: restore `business_id: business_id ?? ownership.business_id` and the test goes red.
type R = { data: unknown; error: { message: string; code?: string } | null }
type Call = { table: string; ops: [string, unknown[]][] }
const calls: Call[] = []
let resolve: (c: Call) => R = () => ({ data: null, error: null })
function q(table: string) {
  const c: Call = { table, ops: [] }
  calls.push(c)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(resolve(c)).then(a, b)
      return (...args: unknown[]) => {
        c.ops.push([String(k), args])
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(resolve(c))
        return p
      }
    },
  })
  return p
}
const fakeClient = {
  from: (t: string) => q(t),
  auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
}
const has = (c: Call, op: string) => c.ops.some((o) => o[0] === op)
const opArgs = (c: Call, op: string) => c.ops.find((o) => o[0] === op)?.[1]
const eqVal = (c: Call, col: string) => c.ops.find((o) => o[0] === 'eq' && o[1][0] === col)?.[1][1]
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

beforeEach(() => {
  calls.length = 0
  resolve = (c) => {
    if (c.table === 'staff_members') return { data: { id: 's1', business_id: 'b1', businesses: { user_id: 'u1' } }, error: null }
    if (c.table === 'staff_documents') return { data: { id: 'd1' }, error: null }
    return { data: null, error: null }
  }
})

describe('POST /api/staff/documents', () => {
  it("ignores a body business_id and uses the staff member's business", async () => {
    const { POST } = await import('./route')
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/staff/documents', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ staff_id: 's1', business_id: 'b-other', document_type: 'id', document_name: 'licence' }),
    }))
    expect(res.status).toBe(200)
    const ins = calls.find((c) => c.table === 'staff_documents' && has(c, 'insert'))!
    expect((opArgs(ins, 'insert')![0] as { business_id: string }).business_id).toBe('b1')
  })
})

// LIVE-REPAIR-4 follow-up — .maybeSingle() + 404, and DELETE must not answer ok when the delete failed.
// MUTATION CHECKS: restore `.single()` in verifyStaffOwnership (the fake rejects it) or drop the
// delete-error check, and the matching test goes red.
describe('staff/documents lookups and delete', () => {
  const call = async (method: string, url: string, body?: unknown) => {
    const mod = await import('./route')
    const fn = (method === 'POST' ? mod.POST : mod.DELETE) as unknown as (r: Request) => Promise<Response>
    return fn(new Request(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }))
  }
  it('POST answers 404 for an unknown staff member (lookup uses maybeSingle)', async () => {
    resolve = (c) => {
      if (c.table === 'staff_members') return has(c, 'single') ? { data: null, error: { message: 'PGRST116 0 rows' } } : { data: null, error: null }
      return { data: { id: 'd1' }, error: null }
    }
    const res = await call('POST', 'http://aria.test/api/staff/documents', { staff_id: 'nope', document_type: 'id', document_name: 'x' })
    expect(res.status).toBe(404)
    expect(calls.some((c) => c.table === 'staff_members' && has(c, 'maybeSingle'))).toBe(true)
  })
  it('DELETE answers 404 for an unknown document', async () => {
    resolve = () => ({ data: null, error: null })
    const res = await call('DELETE', 'http://aria.test/api/staff/documents?id=nope')
    expect(res.status).toBe(404)
  })
  it('DELETE answers 500 when the delete errors', async () => {
    resolve = (c) => {
      if (c.table === 'staff_documents' && has(c, 'delete')) return { data: null, error: { message: 'boom' } }
      if (c.table === 'staff_documents') return { data: { id: 'd1', staff_id: 's1' }, error: null }
      if (c.table === 'staff_members') return { data: { id: 's1', business_id: 'b1', businesses: { user_id: 'u1' } }, error: null }
      return { data: null, error: null }
    }
    const res = await call('DELETE', 'http://aria.test/api/staff/documents?id=d1')
    expect(res.status).toBe(500)
  })
})
