import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 A8 — query.filters columns are limited to FEATURE_SCHEMA's per-table columns;
// business_id and any other column are refused with 400.
// MUTATION CHECK: remove the filters allow-list block and the 400 tests go red.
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

beforeEach(() => {
  calls.length = 0
  resolve = (c) => {
    if (c.table === 'businesses') return { data: { id: 'b1' }, error: null }
    return { data: [], error: null }
  }
})
const post = async (table: string, filters: unknown) => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/features/query', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ business_id: 'b1', query: { table, type: 'count', filters } }),
  }))
}
const tableQueried = (t: string) => calls.some((c) => c.table === t)

describe('POST /api/features/query filters', () => {
  it('refuses a business_id filter', async () => {
    expect((await post('pos_sales', { business_id: 'b-other' })).status).toBe(400)
    expect(tableQueried('pos_sales')).toBe(false)
  })
  it('refuses a column outside the allow-list', async () => {
    expect((await post('staff_members', { tfn: '123' })).status).toBe(400)
    expect(tableQueried('staff_members')).toBe(false)
  })
  it('allows a listed column', async () => {
    const res = await post('pos_sales', { status: 'completed' })
    expect(res.status).toBe(200)
    const c = calls.find((x) => x.table === 'pos_sales')!
    expect(eqVal(c, 'status')).toBe('completed')
    expect(eqVal(c, 'business_id')).toBe('b1')
  })
})

// LIVE-REPAIR-4 follow-up — the array form the feature builder stores, and the other column inputs.
// MUTATION CHECKS: make the array branch push nothing (or map '!=' to 'eq') and the live-leaderboard
// test goes red; drop the group_field/order_by/date_field/field checks and their 400 tests go red.
const postQ = async (query: Record<string, unknown>) => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/features/query', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ business_id: 'b1', query }),
  }))
}
const opsOn = (t: string) => calls.find((c) => c.table === t)?.ops ?? []

describe('POST /api/features/query array filters + column checks', () => {
  it('applies the live leaderboard config ([{field, operator: "!=", value}]) as .neq and returns data', async () => {
    resolve = (c) => c.table === 'businesses' ? { data: { id: 'b1' }, error: null }
      : { data: [{ served_by: 'Ana', total_amount: 10 }, { served_by: 'Ana', total_amount: 5 }], error: null }
    const res = await postQ({ type: 'group_sum', field: 'total_amount', limit: 5, table: 'pos_sales',
      filters: [{ field: 'status', value: 'voided', operator: '!=' }], date_field: 'created_at', date_range: 'this_week', group_field: 'served_by' })
    expect(res.status).toBe(200)
    expect(opsOn('pos_sales')).toContainEqual(['neq', ['status', 'voided']])
    expect((await res.json()).result).toEqual([{ name: 'Ana', value: 15 }])
  })
  it('maps comparison operators', async () => {
    const res = await postQ({ table: 'pos_sales', type: 'count', filters: [{ field: 'total_amount', operator: '>=', value: 5 }, { field: 'status', operator: '=', value: 'completed' }] })
    expect(res.status).toBe(200)
    expect(opsOn('pos_sales')).toContainEqual(['gte', ['total_amount', 5]])
    expect(opsOn('pos_sales')).toContainEqual(['eq', ['status', 'completed']])
  })
  it('refuses business_id / unlisted columns / unknown operators in the array form', async () => {
    expect((await postQ({ table: 'pos_sales', type: 'count', filters: [{ field: 'business_id', operator: '=', value: 'x' }] })).status).toBe(400)
    expect((await postQ({ table: 'pos_sales', type: 'count', filters: [{ field: 'secret', operator: '=', value: 'x' }] })).status).toBe(400)
    expect((await postQ({ table: 'pos_sales', type: 'count', filters: [{ field: 'status', operator: 'like', value: 'x' }] })).status).toBe(400)
    expect((await postQ({ table: 'pos_sales', type: 'count', filters: [{ field: 'status', operator: 'constructor', value: 'x' }] })).status).toBe(400)
    expect(tableQueried('pos_sales')).toBe(false)
  })
  it('refuses unlisted field / group_field / order_by / date_field', async () => {
    expect((await postQ({ table: 'pos_sales', type: 'rows', field: 'total_amount,business_id' })).status).toBe(400)
    expect((await postQ({ table: 'pos_sales', type: 'group_sum', field: 'total_amount', group_field: 'secret' })).status).toBe(400)
    expect((await postQ({ table: 'pos_sales', type: 'count', order_by: 'secret' })).status).toBe(400)
    expect((await postQ({ table: 'pos_sales', type: 'count', date_field: 'secret' })).status).toBe(400)
    expect(tableQueried('pos_sales')).toBe(false)
  })
  it('still allows listed field / group_field / order_by / date_field and "*"', async () => {
    expect((await postQ({ table: 'pos_sales', type: 'rows', field: 'total_amount, served_by', order_by: 'created_at', date_field: 'created_at' })).status).toBe(200)
    expect((await postQ({ table: 'pos_sales', type: 'rows', field: '*' })).status).toBe(200)
  })
})
