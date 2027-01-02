import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 B8 — POST /api/marketing/templates spread the body into the insert (id / created_at were not overridden).
//
// MUTATION CHECK: put `...raw,` back in the insert and the first test goes red.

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

vi.mock('@/lib/access/manager-bid', () => ({ managerBid: async () => 'b1' })) // who may: src/lib/access/manager-bid.test.ts
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => h.fakeDb() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: h.fakeDb() }))

const PROTECTED = { id: undefined, created_at: undefined, business_id: 'b1', is_global: false }

async function call(body: unknown): Promise<Response> {
  const { POST } = await import('./route')
  return POST(new Request('http://aria.test/api/marketing/templates', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })) as Promise<Response>
}

beforeEach(() => {
  h.writes.length = 0
  for (const k of Object.keys(h.rows)) delete h.rows[k]
  for (const k of Object.keys(h.errors)) delete h.errors[k]
  Object.assign(h.rows, { user_active_business: { business_id: 'b1' }, campaign_templates: { id: 't1' } })
})

describe('B8 — request body cannot write protected columns', () => {
  it('a body carrying business_id / id / secret columns does not reach the write', async () => {
    const res = await call({ name: 'Win-back', id: 'other', created_at: '2000-01-01', business_id: 'evil', is_global: true })
    expect(res.status).toBe(200)
    expect(h.writes.length).toBeGreaterThan(0)
    const w = h.writes[0].payload
    for (const [k, v] of Object.entries(PROTECTED)) {
      if (v === undefined) expect(w).not.toHaveProperty(k)
      else expect(w[k]).toBe(v)
    }
  })

  it('the real caller body reaches the write unchanged', async () => {
    const body = { name: 'Win-back', type: 'winback', channel: 'sms', sms_body: 'We miss you' }
    const res = await call(body)
    expect(res.status).toBe(200)
    const { updated_at: _u, ...w } = h.writes[0].payload
    expect(w).toEqual({ ...body, ...{ business_id: 'b1', is_global: false } })
  })
})

describe('B8 — RULE 0', () => {
  it('previously-writable columns (email_subject, email_body, variables) still get through', async () => {
    await call({ name: 'News', type: 'promo', channel: 'email', email_subject: 'Hi', email_body: '<p>x</p>', variables: { first_name: true } })
    expect(h.writes[0].payload).toMatchObject({ email_subject: 'Hi', email_body: '<p>x</p>', variables: { first_name: true } })
  })
})
