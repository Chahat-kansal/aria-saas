import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 B5 — PATCH /api/admin/feature-flags spread the whole body into the update.
//
// MUTATION CHECK: put `.update({ ...body, updated_at })` back and the first test goes red.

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

const PROTECTED = { id: undefined, flag_key: undefined, created_at: undefined }

async function call(body: unknown): Promise<Response> {
  const { PATCH } = await import('./route')
  return PATCH(new Request('http://aria.test/api/admin/feature-flags?flag_key=k', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })) as Promise<Response>
}

beforeEach(() => {
  h.writes.length = 0
  for (const k of Object.keys(h.rows)) delete h.rows[k]
  for (const k of Object.keys(h.errors)) delete h.errors[k]
  Object.assign(h.rows, { feature_flags: { flag_key: 'k' } })
})

describe('B5 — request body cannot write protected columns', () => {
  it('a body carrying business_id / id / secret columns does not reach the write', async () => {
    const res = await call({ is_globally_enabled: true, id: 'other', flag_key: 'renamed', created_at: '2000-01-01' })
    expect(res.status).toBe(200)
    expect(h.writes.length).toBeGreaterThan(0)
    const w = h.writes[0].payload
    for (const [k, v] of Object.entries(PROTECTED)) {
      if (v === undefined) expect(w).not.toHaveProperty(k)
      else expect(w[k]).toBe(v)
    }
  })

  it('the real caller body reaches the write unchanged', async () => {
    const body = { enabled_for_plans: ['pro', 'business'] }
    const res = await call(body)
    expect(res.status).toBe(200)
    const { updated_at: _u, ...w } = h.writes[0].payload
    expect(w).toEqual({ ...body, ...{} })
  })

  it('the audit log still receives the body exactly as sent', async () => {
    const body = { is_globally_enabled: false, id: 'other' }
    await call(body)
    expect(logAdminAction).toHaveBeenLastCalledWith(expect.objectContaining({ details: body, target_id: 'k' }))
  })
})

describe('B5 — RULE 0', () => {
  it('a previously-writable column (enabled_for_business_ids) still gets through', async () => {
    await call({ enabled_for_business_ids: ['b1'], disabled_for_business_ids: [], label: 'Beta' })
    expect(h.writes[0].payload).toMatchObject({ enabled_for_business_ids: ['b1'], disabled_for_business_ids: [], label: 'Beta' })
  })
})
