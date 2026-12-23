import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 B1 — POST/PATCH /api/staff/leave spread the raw body into the staff_leave write.
//
// MUTATION CHECK: put `...(parsed.data)` back in the insert (or `.update(parsed.data)`) and the
// protected-column tests go red.

const h = vi.hoisted(() => {
  const writes: { table: string; op: string; payload: Record<string, unknown> }[] = []
  // table → row returned by reads; 'staff_members' rows keyed by id
  const staff: Record<string, { id: string; business_id: string; businesses: { user_id: string } }> = {}
  const rows: Record<string, unknown> = {}
  const errors: Record<string, { message: string } | undefined> = {}
  function fakeDb() {
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
      from: (table: string) => {
        let op = 'select'
        let payload: Record<string, unknown> | undefined
        const filters: Record<string, unknown> = {}
        const q: Record<string, unknown> = {}
        for (const m of ['select', 'order', 'limit']) q[m] = () => q
        q.eq = (c: string, v: unknown) => { filters[c] = v; return q }
        for (const w of ['update', 'insert']) {
          q[w] = (p: Record<string, unknown>) => { op = w; payload = p; writes.push({ table, op: w, payload: p }); return q }
        }
        const result = () => {
          if (table === 'staff_members' && op === 'select') return staff[String(filters.id)] ?? null
          if (op !== 'select') return { id: 'L1', ...payload }
          return rows[table] ?? null
        }
        q.single = async () => {
          const d = result()
          return d ? { data: d, error: null } : { data: null, error: { code: 'PGRST116', message: '0 rows' } }
        }
        q.maybeSingle = async () => {
          const e = errors[`${table}:${op}`]
          return e ? { data: null, error: e } : { data: result(), error: null }
        }
        q.then = (resolve: (v: unknown) => unknown) => {
          const e = errors[`${table}:${op}`]
          return resolve(e ? { data: null, error: e } : { data: result(), error: null })
        }
        return q
      },
    }
  }
  return { writes, staff, rows, errors, fakeDb }
})

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => h.fakeDb() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: h.fakeDb() }))

async function call(method: 'POST' | 'PATCH', body: unknown, qs = ''): Promise<Response> {
  const mod = await import('./route')
  const handler = method === 'POST' ? mod.POST : mod.PATCH
  return handler(new Request(`http://aria.test/api/staff/leave${qs}`, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })) as Promise<Response>
}

beforeEach(() => {
  h.writes.length = 0
  for (const k of Object.keys(h.staff)) delete h.staff[k]
  for (const k of Object.keys(h.rows)) delete h.rows[k]
  for (const k of Object.keys(h.errors)) delete h.errors[k]
  h.staff.s1 = { id: 's1', business_id: 'b1', businesses: { user_id: 'u1' } }
  h.staff.s2 = { id: 's2', business_id: 'b1', businesses: { user_id: 'u1' } }
  h.staff.evil = { id: 'evil', business_id: 'b9', businesses: { user_id: 'u9' } }
  h.rows.staff_leave = { staff_id: 's1' }
})

const REAL_POST = { staff_id: 's1', leave_type: 'annual', start_date: '2026-12-20', end_date: '2026-12-22', notes: 'trip', business_id: 'b1', days_taken: 3 }

describe('B1 POST — body cannot write protected columns', () => {
  it('business_id comes from the verified staff member; id / created_at / updated_at never reach the insert', async () => {
    const res = await call('POST', { ...REAL_POST, business_id: 'b9', id: 'forged', created_at: '2000-01-01', updated_at: '2000-01-01', bogus: 1 })
    expect(res.status).toBe(200)
    const ins = h.writes.find(w => w.table === 'staff_leave' && w.op === 'insert')!
    expect(ins.payload.business_id).toBe('b1')
    for (const k of ['id', 'created_at', 'updated_at', 'bogus']) expect(ins.payload).not.toHaveProperty(k)
  })

  it('the real dashboard body still inserts every field it sends', async () => {
    const res = await call('POST', REAL_POST)
    expect(res.status).toBe(200)
    const ins = h.writes.find(w => w.op === 'insert')!
    expect(ins.payload).toEqual({ staff_id: 's1', leave_type: 'annual', start_date: '2026-12-20', end_date: '2026-12-22', notes: 'trip', business_id: 'b1', days_taken: 3 })
  })

  // TEAM-3, 24 Dec 2026: this asserted the opposite. Nothing ever set the person back to active, so one approved day off took them off the team list for good.
  it('owner approval at create leaves the staff member on the team: the leave row is what keeps them off those dates', async () => {
    const today = new Date().toISOString().split('T')[0]
    const res = await call('POST', { ...REAL_POST, start_date: today, end_date: today, status: 'approved' })
    expect(res.status).toBe(200)
    expect(h.writes.find(w => w.table === 'staff_members')).toBeUndefined()
  })
})

describe('B1 PATCH — body cannot write protected columns or re-home the row', () => {
  it('business_id / id / created_at in the body never reach the update', async () => {
    const res = await call('PATCH', { status: 'approved', business_id: 'b9', id: 'x', created_at: '2000-01-01' }, '?id=L1')
    expect(res.status).toBe(200)
    expect(h.writes[0].payload).toEqual({ status: 'approved' })
  })

  it('re-pointing the leave at another business\u2019s staff member is refused', async () => {
    const res = await call('PATCH', { staff_id: 'evil' }, '?id=L1')
    expect(res.status).toBe(403)
    expect(h.writes).toHaveLength(0)
  })

  it('re-pointing at the owner\u2019s own staff member still works', async () => {
    const res = await call('PATCH', { staff_id: 's2' }, '?id=L1')
    expect(res.status).toBe(200)
    expect(h.writes[0].payload).toEqual({ staff_id: 's2' })
  })
})

describe('LR4 follow-ups — swap partner, ownership read errors, on_leave error', () => {
  it('POST: a swap partner from another business is refused, nothing inserted', async () => {
    const res = await call('POST', { ...REAL_POST, swap_with_staff_id: 'evil' })
    expect(res.status).toBe(403)
    expect(h.writes).toHaveLength(0)
  })

  it('POST: a swap partner in the same business is kept', async () => {
    const res = await call('POST', { ...REAL_POST, swap_with_staff_id: 's2' })
    expect(res.status).toBe(200)
    expect(h.writes[0].payload.swap_with_staff_id).toBe('s2')
  })

  it('PATCH: a swap partner from another business is refused', async () => {
    const res = await call('PATCH', { swap_with_staff_id: 'evil' }, '?id=L1')
    expect(res.status).toBe(403)
    expect(h.writes).toHaveLength(0)
  })

  // MUTATION CHECK: put `.single()` back (error ignored) and this reads as 404 "Not found".
  it('POST: a failed ownership read is a 500, not a 404', async () => {
    h.errors['staff_members:select'] = { message: 'db down' }
    const res = await call('POST', REAL_POST)
    expect(res.status).toBe(500)
    expect(h.writes).toHaveLength(0)
  })

  it('POST: leave that covers today no longer depends on a second write to the staff record', async () => {
    h.errors['staff_members:update'] = { message: 'nope' }
    const today = new Date().toISOString().split('T')[0]
    const res = await call('POST', { ...REAL_POST, start_date: today, end_date: today, status: 'approved' })
    expect(res.status).toBe(200)
  })
})
