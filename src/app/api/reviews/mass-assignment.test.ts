import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 B4 — PATCH /api/reviews wrote the raw body.
//
// MUTATION CHECK: put `.update(raw)` in place of `.update(body)` and the first test goes red.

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

const PROTECTED = { business_id: undefined, id: undefined, created_at: undefined }

async function call(body: unknown): Promise<Response> {
  const { PATCH } = await import('./route')
  return PATCH(new Request('http://aria.test/api/reviews?id=r1', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })) as Promise<Response>
}

beforeEach(() => {
  h.writes.length = 0
  for (const k of Object.keys(h.rows)) delete h.rows[k]
  for (const k of Object.keys(h.errors)) delete h.errors[k]
  Object.assign(h.rows, { reviews: { business_id: 'b1' }, businesses: { id: 'b1' } })
})

describe('B4 — request body cannot write protected columns', () => {
  it('a body carrying business_id / id / secret columns does not reach the write', async () => {
    const res = await call({ response: 'Thanks!', business_id: 'evil', id: 'other', created_at: '2000-01-01' })
    expect(res.status).toBe(200)
    expect(h.writes.length).toBeGreaterThan(0)
    const w = h.writes[0].payload
    for (const [k, v] of Object.entries(PROTECTED)) {
      if (v === undefined) expect(w).not.toHaveProperty(k)
      else expect(w[k]).toBe(v)
    }
  })

  it('the real caller body reaches the write unchanged', async () => {
    const body = { response: 'Thanks!', responded_at: '2026-12-18T00:00:00Z', sentiment: 'positive' }
    const res = await call(body)
    expect(res.status).toBe(200)
    const { updated_at: _u, ...w } = h.writes[0].payload
    expect(w).toEqual({ ...body, ...{} })
  })
})

describe('B4 — 0 rows is a 404, not a PGRST116 500', () => {
  // MUTATION CHECK: put `.single()` back on the reviews read and this goes red (500).
  it('PATCH: an unknown review id is a 404', async () => {
    delete h.rows.reviews
    const res = await call({ response: 'x' })
    expect(res.status).toBe(404)
    expect(h.writes).toHaveLength(0)
  })

  // MUTATION CHECK: put `.single()` back on the PATCH businesses read and this goes red (500).
  it('PATCH: a review in a business the user does not own is a 403', async () => {
    delete h.rows.businesses
    const res = await call({ response: 'x' })
    expect(res.status).toBe(403)
    expect(h.writes).toHaveLength(0)
  })

  // MUTATION CHECK: put `.single()` back on the GET businesses read and this goes red (500).
  it('GET: a business the user does not own is a 404', async () => {
    delete h.rows.businesses
    const { GET } = await import('./route')
    const res = await GET(new Request('http://aria.test/api/reviews?business_id=b9')) as Response
    expect(res.status).toBe(404)
  })

  it('PATCH: a real read error is a 500', async () => {
    h.errors['reviews:select'] = { message: 'read failed' }
    const res = await call({ response: 'x' })
    expect(res.status).toBe(500)
  })
})
