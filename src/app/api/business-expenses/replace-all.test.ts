import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 B4 — PUT /api/business-expenses deleted every expense, unchecked, before inserting;
// a missing body wiped everything and a failed insert left zero rows.
//
// MUTATION CHECK: restore `incoming = Array.isArray(...) ? ... : []` + delete-first and the
// "missing body" and "failed insert" tests go red.

const h = vi.hoisted(() => {
  const state = {
    table: [] as { id: string; business_id: string; label: string; amount: number; sort_order: number }[],
    insertError: null as null | { message: string },
    deleteError: null as null | { message: string },
    seq: 0,
  }
  function fakeDb() {
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
      from: () => {
        let op = 'select'
        let ins: typeof state.table = []
        const filters: Record<string, unknown> = {}
        let inIds: string[] | null = null
        const q: Record<string, unknown> = {}
        for (const m of ['select', 'order', 'limit', 'range']) q[m] = () => q
        q.eq = (c: string, v: unknown) => { filters[c] = v; return q }
        q.in = (_c: string, v: string[]) => { inIds = v; return q }
        q.delete = () => { op = 'delete'; return q }
        q.insert = (rows: Omit<(typeof state.table)[number], 'id'>[]) => {
          op = 'insert'
          ins = rows.map(r => ({ ...r, id: `n${++h.state.seq}` }))
          return q
        }
        q.maybeSingle = async () => ({ data: { id: 'b1' }, error: null })
        q.then = (resolve: (v: unknown) => unknown) => {
          if (op === 'insert') {
            if (state.insertError) return resolve({ data: null, error: state.insertError })
            state.table.push(...ins)
            return resolve({ data: ins, error: null })
          }
          if (op === 'delete') {
            if (state.deleteError) return resolve({ data: null, error: state.deleteError })
            state.table = state.table.filter(r => !(r.business_id === filters.business_id && (inIds === null || inIds.includes(r.id))))
            return resolve({ data: null, error: null })
          }
          return resolve({ data: state.table.filter(r => r.business_id === filters.business_id), error: null })
        }
        return q
      },
    }
  }
  return { state, fakeDb }
})

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => h.fakeDb() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: h.fakeDb() }))
vi.mock('@/lib/community/resolveOwnerBusinessId', () => ({ resolveOwnerBusinessId: async () => 'b1' }))

async function put(body?: unknown): Promise<Response> {
  const { PUT } = await import('./route')
  return PUT(new Request('http://aria.test/api/business-expenses', {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })) as Promise<Response>
}

const labels = () => h.state.table.filter(r => r.business_id === 'b1').map(r => r.label).sort()

beforeEach(() => {
  h.state.seq = 0
  h.state.insertError = null
  h.state.deleteError = null
  h.state.table = [
    { id: 'o1', business_id: 'b1', label: 'Rent', amount: 4000, sort_order: 0 },
    { id: 'o2', business_id: 'b1', label: 'Power', amount: 300, sort_order: 1 },
    { id: 'x1', business_id: 'b2', label: 'Other biz', amount: 1, sort_order: 0 },
  ]
})

describe('B4 — replace-all cannot wipe the list by accident', () => {
  it('a missing body is a 400 and nothing is deleted', async () => {
    const res = await put()
    expect(res.status).toBe(400)
    expect(labels()).toEqual(['Power', 'Rent'])
  })

  it('a body without `expenses` is a 400 and nothing is deleted', async () => {
    const res = await put({ foo: 1 })
    expect(res.status).toBe(400)
    expect(labels()).toEqual(['Power', 'Rent'])
  })

  it('an explicit [] still clears the list (unchanged behaviour)', async () => {
    const res = await put({ expenses: [] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ expenses: [] })
    expect(labels()).toEqual([])
    expect(h.state.table.map(r => r.id)).toEqual(['x1'])
  })

  it('a valid list replaces the old one (unchanged behaviour)', async () => {
    const res = await put({ expenses: [{ label: ' Wages ', amount: '1500' }, { label: '', amount: 1 }] })
    expect(res.status).toBe(200)
    const j = await res.json() as { expenses: { label: string; amount: number; sort_order: number }[] }
    expect(j.expenses.map(e => [e.label, e.amount, e.sort_order])).toEqual([['Wages', 1500, 0]])
    expect(labels()).toEqual(['Wages'])
  })

  it('MS-MONEY: receipts and dated bills are not on the list, and saving neither deletes nor copies them', async () => {
    const keep = [{ id: 'r1', label: 'Officeworks', created_at: '2026-12-01T00:00:00+00:00' }, { id: 'r2', label: 'Plumber', expense_date: '2026-12-02' }, { id: 'r3', label: 'Milk Co', supplier_invoice_id: 'inv' }]
    h.state.table.push(...keep.map(k => ({ business_id: 'b1', amount: 88, sort_order: 0, ...k })))
    const shown = await ((await (await import('./route')).GET(new Request('http://aria.test/api/business-expenses'))) as Response).json() as { expenses: Array<{ label: string; amount: number }> }
    expect(shown.expenses.map(e => e.label)).toEqual(['Rent', 'Power'])
    expect((await put(shown)).status).toBe(200)
    expect(labels()).toEqual(['Milk Co', 'Officeworks', 'Plumber', 'Power', 'Rent'])
    expect(h.state.table.filter(r => r.id.startsWith('r'))).toHaveLength(3)
    await put({ expenses: [] }); expect(labels()).toEqual(['Milk Co', 'Officeworks', 'Plumber'])
  })

  it('a failed insert is a 500 and the old list is still there', async () => {
    h.state.insertError = { message: 'insert failed' }
    const res = await put({ expenses: [{ label: 'Wages', amount: 1 }] })
    expect(res.status).toBe(500)
    expect(labels()).toEqual(['Power', 'Rent'])
  })

  it('a failed delete is reported as a 500, not swallowed', async () => {
    h.state.deleteError = { message: 'delete failed' }
    const res = await put({ expenses: [] })
    expect(res.status).toBe(500)
  })
})
