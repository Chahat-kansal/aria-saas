import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 B1 — PUT /api/tickets/templates/[id] spread the whole body into the update.
//
// MUTATION CHECK: put `.update({ ...body, updated_at })` back in place of the allow-listed `update` and the first test goes red.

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
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1', userCanUseBusiness: async () => true }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => h.fakeDb() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: h.fakeDb() }))

const PROTECTED = { business_id: undefined, id: undefined, created_at: undefined }

async function call(body: unknown): Promise<Response> {
  const { PUT } = await import('./route')
  return PUT(new Request('http://aria.test/api/tickets/templates/t1', {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), { params: { id: 't1' } }) as Promise<Response>
}

beforeEach(() => {
  h.writes.length = 0
  for (const k of Object.keys(h.rows)) delete h.rows[k]
  for (const k of Object.keys(h.errors)) delete h.errors[k]
  Object.assign(h.rows, { user_active_business: { business_id: 'b1' }, pos_shelf_ticket_templates: { id: 't1' } })
})

describe('B1 — request body cannot write protected columns', () => {
  it('a body carrying business_id / id / secret columns does not reach the write', async () => {
    const res = await call({ name: 'Shelf', business_id: 'evil', id: 'other', created_at: '2000-01-01' })
    expect(res.status).toBe(200)
    expect(h.writes.length).toBeGreaterThan(0)
    const w = h.writes[0].payload
    for (const [k, v] of Object.entries(PROTECTED)) {
      if (v === undefined) expect(w).not.toHaveProperty(k)
      else expect(w[k]).toBe(v)
    }
  })

  it('the real caller body reaches the write unchanged', async () => {
    const body = { name: 'Shelf', canvas_elements: [{ id: 'e1', type: 'text' }], background_color: '#fff', width_mm: 283, height_mm: 198, layout: 'a', is_default: false }
    const res = await call(body)
    expect(res.status).toBe(200)
    const { updated_at: _u, ...w } = h.writes[0].payload
    expect(w).toEqual({ ...body, ...{} })
  })
})

describe('B1 — RULE 0 and the default reset', () => {
  it('a previously-writable design column still gets through', async () => {
    await call({ show_barcode: true, accent_color: '#2D5240', corner_radius: 4 })
    expect(h.writes[0].payload).toMatchObject({ show_barcode: true, accent_color: '#2D5240', corner_radius: 4 })
  })

  // MUTATION CHECK: drop the `if (resetErr) return …` line and this goes red (200).
  it('a failed is_default reset is a 500, not a silent 200', async () => {
    h.errors['pos_shelf_ticket_templates:update:then'] = { message: 'reset failed' }
    const res = await call({ name: 'Shelf', is_default: true })
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('reset failed')
  })
})
