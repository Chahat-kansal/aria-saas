import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 B7 — POST and PATCH /api/admin/announcements wrote the raw body.
//
// MUTATION CHECK: put `{ ...raw, created_by }` in the insert (or `.update(raw)` in PATCH) and the first test goes red.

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

const PROTECTED = { id: undefined, created_at: undefined, created_by: 'admin@aria.test' }

async function call(body: unknown, method = 'POST'): Promise<Response> {
  const mod = await import('./route')
  const handler = method === 'POST' ? mod.POST : mod.PATCH
  return handler(new Request('http://aria.test/api/admin/announcements' + (method === 'PATCH' ? '?id=a1' : ''), {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })) as Promise<Response>
}

beforeEach(() => {
  h.writes.length = 0
  for (const k of Object.keys(h.rows)) delete h.rows[k]
  for (const k of Object.keys(h.errors)) delete h.errors[k]
  Object.assign(h.rows, { announcements: { id: 'a1' } })
})

describe('B7 — request body cannot write protected columns', () => {
  it('a body carrying business_id / id / secret columns does not reach the write', async () => {
    const res = await call({ title: 'Hello', message: 'm', id: 'other', created_at: '2000-01-01', created_by: 'evil@x' })
    expect(res.status).toBe(200)
    expect(h.writes.length).toBeGreaterThan(0)
    const w = h.writes[0].payload
    for (const [k, v] of Object.entries(PROTECTED)) {
      if (v === undefined) expect(w).not.toHaveProperty(k)
      else expect(w[k]).toBe(v)
    }
  })

  it('the real caller body reaches the write unchanged', async () => {
    const body = { title: 'Hello', message: 'Body', type: 'info', show_to_plans: null, cta_label: null, cta_href: null, expires_at: null }
    const res = await call(body)
    expect(res.status).toBe(200)
    const { updated_at: _u, ...w } = h.writes[0].payload
    expect(w).toEqual({ ...body, ...{ created_by: 'admin@aria.test' } })
  })

  it('PATCH: protected columns do not reach the update', async () => {
    await call({ is_active: false, id: 'other', created_at: '2000-01-01', created_by: 'evil@x' }, 'PATCH')
    expect(h.writes[0].payload).toEqual({ is_active: false })
  })

  it('PATCH: the real caller body reaches the update unchanged', async () => {
    await call({ is_active: true }, 'PATCH')
    expect(h.writes[0].payload).toEqual({ is_active: true })
  })
})

describe('B7 — RULE 0', () => {
  it('PATCH: previously-writable columns (title, show_to_industries) still get through', async () => {
    await call({ title: 'Edited', show_to_industries: ['cafe'] }, 'PATCH')
    expect(h.writes[0].payload).toEqual({ title: 'Edited', show_to_industries: ['cafe'] })
  })

  it('POST: is_active and show_to_industries still get through', async () => {
    await call({ title: 'T', message: 'M', is_active: false, show_to_industries: ['retail'] })
    expect(h.writes[0].payload).toMatchObject({ is_active: false, show_to_industries: ['retail'] })
  })
})
