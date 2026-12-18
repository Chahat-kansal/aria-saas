import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 A4 — business_id comes from the body; a caller who neither owns nor belongs to that
// business must be refused before its name/ABN/templates are read or a template is written for it.
// MUTATION CHECK: remove the `if (!biz || biz.user_id !== user.id) { ... verifyBusinessAccess ... }`
// block and the first test goes red (it would answer 200 with the other business's template).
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

let owner = 'someone-else'
beforeEach(() => {
  calls.length = 0
  resolve = (c) => {
    if (c.table === 'businesses') {
      // An ownership query (filtered by user_id) only matches the real owner — like the database.
      const byUser = eqVal(c, 'user_id')
      if (byUser !== undefined && byUser !== owner) return { data: null, error: null }
      return { data: { name: 'Other Co', abn: '1', industry: 'cafe', city: 'x', user_id: owner }, error: null }
    }
    if (c.table === 'document_templates') return { data: { html_template: '<html>T</html>' }, error: null }
    return { data: null, error: null } // user_active_business / pos_users: no membership
  }
})
const post = async () => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/documents/generate', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'invoice', data: {}, business_id: 'b-other' }),
  }))
}

describe('POST /api/documents/generate', () => {
  it("refuses a business the caller neither owns nor belongs to", async () => {
    owner = 'someone-else'
    const res = await post()
    expect(res.status).toBe(403)
    expect(calls.some((c) => c.table === 'document_templates')).toBe(false)
  })
  it("serves the owner's own business", async () => {
    owner = 'u1'
    const res = await post()
    expect(res.status).toBe(200)
    expect((await res.json()).html).toBe('<html>T</html>')
  })
})
