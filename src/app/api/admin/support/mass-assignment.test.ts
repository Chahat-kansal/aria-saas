import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 B9 — POST /api/admin/support inserted the raw body.
//
// MUTATION CHECK: put `.insert(raw)` in place of `.insert(body)` and the first test goes red.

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

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => h.fakeDb() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: h.fakeDb() }))
const logAdminAction = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/lib/admin', () => ({
  getAdminClient: () => h.fakeDb(),
  isAdminEmail: () => true,
  logAdminAction,
}))

const PROTECTED = { business_id: undefined, id: undefined, created_at: undefined }

async function call(body: unknown): Promise<Response> {
  const { POST } = await import('./route')
  return POST(new Request('http://aria.test/api/admin/support', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })) as Promise<Response>
}

beforeEach(() => {
  h.writes.length = 0
  for (const k of Object.keys(h.rows)) delete h.rows[k]
  for (const k of Object.keys(h.errors)) delete h.errors[k]
  Object.assign(h.rows, { support_tickets: { id: 's1' } })
})

describe('B9 — request body cannot write protected columns', () => {
  it('a body carrying business_id / id / secret columns does not reach the write', async () => {
    const res = await call({ subject: 'Help', message: 'm', user_email: 'o@x', business_id: 'evil', id: 'other', created_at: '2000-01-01' })
    expect(res.status).toBe(200)
    expect(h.writes.length).toBeGreaterThan(0)
    const w = h.writes[0].payload
    for (const [k, v] of Object.entries(PROTECTED)) {
      if (v === undefined) expect(w).not.toHaveProperty(k)
      else expect(w[k]).toBe(v)
    }
  })

  it('the real caller body reaches the write unchanged', async () => {
    const body = { subject: 'Help', message: 'Printer offline', user_email: 'owner@sip.test', priority: 'high', status: 'open' }
    const res = await call(body)
    expect(res.status).toBe(200)
    const { updated_at: _u, ...w } = h.writes[0].payload
    expect(w).toEqual({ ...body, ...{} })
  })
})

describe('admin/support PATCH — whole-body update', () => {
  async function patch(body: unknown): Promise<Response> {
    const { PATCH } = await import('./route')
    return PATCH(new Request('http://aria.test/api/admin/support?id=s1', {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })) as Promise<Response>
  }

  // MUTATION CHECK: put `.update(body)` back in place of `.update(update)` and this goes red.
  it('business_id / id / created_at from the body do not reach the update', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const res = await patch({ status: 'open', business_id: 'evil', id: 'other', created_at: '2000-01-01' })
    expect(res.status).toBe(200)
    const w = h.writes[0].payload
    expect(w).not.toHaveProperty('business_id')
    expect(w).not.toHaveProperty('id')
    expect(w).not.toHaveProperty('created_at')
  })

  it('the real caller bodies reach the update unchanged (resolved_at still stamped)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await patch({ admin_reply: 'Fixed', status: 'resolved' })
    const { resolved_at, ...w } = h.writes[0].payload
    expect(w).toEqual({ admin_reply: 'Fixed', status: 'resolved' })
    expect(typeof resolved_at).toBe('string')
    h.writes.length = 0
    await patch({ priority: 'high' })
    expect(h.writes[0].payload).toEqual({ priority: 'high' })
  })
})
