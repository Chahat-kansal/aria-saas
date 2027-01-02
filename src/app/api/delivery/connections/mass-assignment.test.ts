import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 B3 — PATCH /api/delivery/connections passed every non-id key to the update.
//
// MUTATION CHECK: put `const { id, ...updates } = parsed.data` back and the first test goes red.

const h = vi.hoisted(() => {
  const writes: { table: string; op: string; payload: Record<string, unknown> }[] = []
  const rows: Record<string, unknown> = {}
  // `${table}:${op}` → the error that operation returns (op: select | update | insert | upsert | delete)
  const errors: Record<string, { message: string } | undefined> = {}
  function fakeDb() {
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'admin@aria.test' } }, error: null }) },
      from: (table: string) => {
        let op = 'select'
        const q: Record<string, unknown> = {}
        for (const m of ['select', 'eq', 'neq', 'order', 'limit', 'or']) q[m] = () => q
        q.delete = () => { op = 'delete'; return q }
        for (const w of ['update', 'insert', 'upsert']) {
          q[w] = (payload: Record<string, unknown>) => { op = w; writes.push({ table, op: w, payload }); return q }
        }
        const err = () => errors[`${table}:${op}`] ?? null
        q.maybeSingle = async () => ({ data: err() ? null : rows[table] ?? null, error: err() })
        // Like PostgREST: .single() on 0 rows is an error (PGRST116), not null data.
        q.single = async () => {
          if (err()) return { data: null, error: err() }
          const d = rows[table]
          return d ? { data: d, error: null } : { data: null, error: { code: 'PGRST116', message: '0 rows' } }
        }
        q.then = (resolve: (v: unknown) => unknown) => {
          const e = errors[`${table}:${op}:then`] ?? err()
          return resolve({ data: e ? null : rows[table] ?? null, error: e })
        }
        return q
      },
    }
  }
  return { writes, rows, errors, fakeDb }
})

// Which shop this is has its own tests (src/lib/auth/shop-wall.test.ts).
// Whether they are the owner has its own tests (src/lib/access/owner-only.test.ts).
vi.mock('@/lib/access/membership', () => ({ isShopOwner: async () => true, ACCOUNTS_OWNER_ONLY: '/x' }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1', userCanUseBusiness: async () => true }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => h.fakeDb() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: h.fakeDb() }))

const PROTECTED = { business_id: undefined, id: undefined, webhook_secret: undefined, api_key_encrypted: undefined, created_at: undefined }

async function call(body: unknown): Promise<Response> {
  const { PATCH } = await import('./route')
  return PATCH(new Request('http://aria.test/api/delivery/connections', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })) as Promise<Response>
}

beforeEach(() => {
  h.writes.length = 0
  for (const k of Object.keys(h.rows)) delete h.rows[k]
  for (const k of Object.keys(h.errors)) delete h.errors[k]
  Object.assign(h.rows, { user_active_business: { business_id: 'b1' }, third_party_delivery_connections: { id: 'c1' } })
})

describe('B3 — request body cannot write protected columns', () => {
  it('a body carrying business_id / id / secret columns does not reach the write', async () => {
    const res = await call({ id: 'c1', auto_accept: true, business_id: 'evil', webhook_secret: 's', api_key_encrypted: 'k', created_at: '2000-01-01' })
    expect(res.status).toBe(200)
    expect(h.writes.length).toBeGreaterThan(0)
    const w = h.writes[0].payload
    for (const [k, v] of Object.entries(PROTECTED)) {
      if (v === undefined) expect(w).not.toHaveProperty(k)
      else expect(w[k]).toBe(v)
    }
  })

  it('the real caller body reaches the write unchanged', async () => {
    const body = { auto_accept: true }
    const res = await call({ id: 'c1', ...body })
    expect(res.status).toBe(200)
    const { updated_at: _u, ...w } = h.writes[0].payload
    expect(w).toEqual({ ...body, ...{} })
  })
})

describe('B3 — RULE 0 and the GET read error', () => {
  it('previously-writable columns (store_id, commission_rate) still get through', async () => {
    await call({ id: 'c1', store_id: 'UE-123', store_name: 'Sip', commission_rate: 25 })
    expect(h.writes[0].payload).toMatchObject({ store_id: 'UE-123', store_name: 'Sip', commission_rate: 25 })
  })

  // MUTATION CHECK: drop the `if (error) return …` line in GET and this goes red (200 + list).
  it('GET: a read error is a 500, not an empty list', async () => {
    h.errors['third_party_delivery_connections:select'] = { message: 'read failed' }
    const { GET } = await import('./route')
    const res = await GET(new Request('http://aria.test/api/delivery/connections')) as Response
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('read failed')
  })
})
