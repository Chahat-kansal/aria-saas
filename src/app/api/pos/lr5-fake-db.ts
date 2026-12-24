// LIVE-REPAIR-5 — a tiny in-memory stand-in for the Supabase query builder, shared by the
// worker-A mass-assignment / cross-business tests under src/app/api/pos. Test-only: nothing in
// the app imports it. Selects honour .eq() filters against `state.tables`, so ownership checks
// are exercised against rows that do or do not belong to the caller's business.

export type Write = { table: string; op: string; payload: unknown; filters: [string, unknown][]; options?: unknown }

export const state = {
  tables: {} as Record<string, Record<string, unknown>[]>,
  writes: [] as Write[],
  /** `${table}:${op}` → error returned by that operation */
  errors: {} as Record<string, { message: string; code?: string } | undefined>,
  user: { id: 'u1', email: 'owner@sip.test' } as { id: string; email: string } | null,
}

export function reset() {
  state.tables = {}
  state.writes = []
  state.errors = {}
  state.user = { id: 'u1', email: 'owner@sip.test' }
}

export function fakeDb() {
  return {
    auth: { getUser: async () => ({ data: { user: state.user }, error: null }) },
    rpc: async () => ({ data: 'PO-TEST-0001', error: null }),
    from(table: string) {
      let op = 'select'
      let payload: unknown
      let options: unknown
      const filters: [string, unknown][] = []
      const q: Record<string, unknown> = {}
      const rows = () => (state.tables[table] ?? []).filter(r => filters.every(([c, v]) => String(r[c]) === String(v)))
      const err = () => state.errors[`${table}:${op}`] ?? null
      for (const m of ['neq', 'order', 'limit', 'in', 'gte', 'lte', 'gt', 'not', 'or', 'is', 'range']) q[m] = () => q
      q.select = () => q
      q.eq = (c: string, v: unknown) => { filters.push([c, v]); return q }
      q.delete = () => { op = 'delete'; state.writes.push({ table, op, payload: undefined, filters }); return q }
      for (const w of ['update', 'insert', 'upsert']) {
        q[w] = (p: unknown, o?: unknown) => {
          op = w; payload = p; options = o
          state.writes.push({ table, op: w, payload: p, filters, options: o })
          return q
        }
      }
      const result = () => {
        if (err()) return { data: null, error: err() }
        if (op === 'select') return { data: rows()[0] ?? null, error: null }
        return { data: Array.isArray(payload) ? payload[0] : (payload ?? null), error: null }
      }
      q.maybeSingle = async () => result()
      q.single = async () => {
        const r = result()
        if (!r.error && r.data == null) return { data: null, error: { code: 'PGRST116', message: '0 rows' } }
        return r
      }
      q.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
        const e = err()
        const v = e ? { data: null, error: e } : { data: op === 'select' ? rows() : null, error: null, count: rows().length }
        return Promise.resolve(v).then(resolve, reject)
      }
      void options
      return q
    },
  }
}

export function jsonReq(url: string, method: string, body: unknown): Request {
  return new Request(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

/** The writes to one table with one op. */
export function writesTo(table: string, op: string) {
  return state.writes.filter(w => w.table === table && w.op === op)
}

/** Invoke a route handler export with a request and (optional) route context. */
export async function call(handler: unknown, req: Request, ctx: unknown = {}): Promise<Response> {
  return (handler as (r: Request, c: unknown) => Promise<Response>)(req, ctx)
}

/** The keys a route must never let a body write. */
export function expectNoProtected(payload: unknown, keys: string[] = ['id', 'business_id', 'created_at']) {
  const p = payload as Record<string, unknown>
  return keys.filter(k => k in p && !(k === 'business_id' && p[k] === 'biz-1'))
}
