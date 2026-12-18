import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 D2 — a failed soft-delete must not answer ok:true or be audited as requested.
// MUTATION CHECK: drop the `if (softDeleteErr) { ... }` block in route.ts and the first test goes red.

// Minimal chainable Supabase fake: every builder method chains; awaiting (or .single/.maybeSingle)
// resolves to `resolve(table, ops)`. Records every op so a test can see what was written.
type R = { data: unknown; error: { message: string; code?: string } | null }
const calls: { table: string; ops: string[] }[] = []
let resolve: (table: string, ops: string[]) => R = () => ({ data: null, error: null })
function q(table: string) {
  const ops: string[] = []
  calls.push({ table, ops })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(resolve(table, ops)).then(a, b)
      return () => {
        ops.push(String(k))
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(resolve(table, ops))
        return p
      }
    },
  })
  return p
}
const fakeClient = {
  from: (t: string) => q(t),
  auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'admin@aria.test' } }, error: null }) },
}
const writeOp = (ops: string[]) => ops.find((o) => ['update', 'delete', 'insert', 'upsert'].includes(o))

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fakeClient, userId: 'u1', businessId: 'b1' }),
}))
const audit = vi.fn(async () => undefined)
vi.mock('@/lib/audit', () => ({ logAuditEvent: audit }))

const del = async () => {
  const { DELETE } = await import('./route')
  return (DELETE as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/visa/delete-all-data?business_id=b1', {
    method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE ALL VISA DATA' }),
  }))
}
beforeEach(() => { calls.length = 0; audit.mockClear() })
const reads = (): R => ({ data: { id: 'b1', name: 'Sip' }, error: null })

describe('DELETE /api/visa/delete-all-data', () => {
  it('answers 500 and does not audit when one soft-delete errors', async () => {
    resolve = (t, ops) => writeOp(ops) ? { data: null, error: t === 'visa_documents' ? { message: 'boom' } : null } : reads()
    const res = await del()
    expect(res.status).toBe(500)
    expect(audit).not.toHaveBeenCalled()
  })
  it('answers ok when every soft-delete works', async () => {
    resolve = (_t, ops) => writeOp(ops) ? { data: null, error: null } : reads()
    const res = await del()
    expect(res.status).toBe(200)
    expect(audit).toHaveBeenCalledTimes(1)
  })
})
