/**
 * BRAIN-1 P1 — an in-memory stand-in for the Supabase admin client, for the snapshot's unit test and
 * the Ask eval. TEST/EVAL ONLY — nothing in the app imports it.
 *
 * It really filters (eq / neq / gte / lte / lt / in / is null / not … is null), orders, limits, counts
 * (`{ count: 'exact', head: true }`), and records upserts/inserts. A table listed in `fail` returns
 * `{ error }` for every read, so a test can prove a failed read becomes UNKNOWN rather than zero.
 * `rowCap` mimics PostgREST's max-rows (1000 by default on Supabase).
 */
type Row = Record<string, unknown>

export interface FakeDb {
  tables: Record<string, Row[]>
  fail: Set<string>
  writes: Array<{ table: string; op: 'upsert' | 'insert'; row: unknown }>
  rowCap: number
  from(table: string): unknown
}

export function makeFakeDb(tables: Record<string, Row[]> = {}, opts: { fail?: string[]; rowCap?: number } = {}): FakeDb {
  const db: FakeDb = {
    tables,
    fail: new Set(opts.fail ?? []),
    writes: [],
    rowCap: opts.rowCap ?? 1000,
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = []
      let head = false
      let wantCount = false
      let order: { col: string; asc: boolean } | null = null
      let lim: number | null = null
      let skip = 0
      const rows = () => {
        let out = (db.tables[table] ?? []).filter(r => filters.every(f => f(r)))
        if (order) {
          const { col, asc } = order
          out = [...out].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (asc ? 1 : -1))
        }
        return out
      }
      const result = () => {
        if (db.fail.has(table)) return { data: null, count: null, error: { message: `fake: ${table} unavailable` } }
        const all = rows()
        const capped = all.slice(skip, skip + Math.min(lim ?? Infinity, db.rowCap))
        return { data: head ? null : capped, count: wantCount ? all.length : null, error: null }
      }
      const q: Record<string, unknown> = {
        select: (_cols?: string, o?: { count?: string; head?: boolean }) => { head = !!o?.head; wantCount = o?.count === 'exact'; return q },
        eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return q },
        neq: (c: string, v: unknown) => { filters.push(r => r[c] !== v); return q },
        gte: (c: string, v: string) => { filters.push(r => r[c] != null && String(r[c]) >= v); return q },
        lte: (c: string, v: string) => { filters.push(r => r[c] != null && String(r[c]) <= v); return q },
        lt: (c: string, v: string) => { filters.push(r => r[c] != null && String(r[c]) < v); return q },
        // REPAIR-6 — the revenue sum pages by keyset (`id > last`); without this the fake could not page.
        gt: (c: string, v: string) => { filters.push(r => r[c] != null && String(r[c]) > v); return q },
        in: (c: string, vs: unknown[]) => { filters.push(r => vs.includes(r[c])); return q },
        is: (c: string, v: unknown) => { filters.push(r => (v === null ? r[c] == null : r[c] === v)); return q },
        not: (c: string, op: string, v: unknown) => { if (op === 'is' && v === null) filters.push(r => r[c] != null); return q },
        order: (col: string, o?: { ascending?: boolean }) => { order ??= { col, asc: o?.ascending !== false }; return q }, // a second .order() only breaks ties
        range: (from: number, to: number) => { skip = from; lim = to - from + 1; return q },
        limit: (n: number) => { lim = n; return q },
        maybeSingle: async () => { const r = result(); return { data: r.data ? (r.data as Row[])[0] ?? null : null, error: r.error } },
        single: async () => { const r = result(); return { data: r.data ? (r.data as Row[])[0] ?? null : null, error: r.error } },
        upsert: async (row: Row, o?: { onConflict?: string }) => {
          db.writes.push({ table, op: 'upsert', row })
          const key = o?.onConflict
          const t = (db.tables[table] ??= [])
          const i = key ? t.findIndex(r => r[key] === row[key]) : -1
          if (i >= 0) t[i] = { ...row } ; else t.push({ ...row })
          return { error: null }
        },
        insert: async (row: Row | Row[]) => {
          db.writes.push({ table, op: 'insert', row })
          ;(db.tables[table] ??= []).push(...(Array.isArray(row) ? row : [row]))
          return { error: null }
        },
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej),
      }
      return q
    },
  }
  return db
}
