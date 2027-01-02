/**
 * PARITY-12 — a small in-memory Supabase stand-in for the proactive suite's unit tests. TEST ONLY: nothing in
 * the app imports it. Unlike snapshot-fake-db it also UPDATES, enforces declared UNIQUE keys (23505, the way
 * the real grant-uses table refuses a second use), and returns `.select()` after a write.
 */
type Row = Record<string, unknown>

export interface TestDb {
  tables: Record<string, Row[]>
  unique: Record<string, string[][]>
  log: Array<{ table: string; op: string; payload: unknown }>
  from(table: string): unknown
}

let seq = 0
const at = (r: Row, c: string): unknown => (c.includes('->') ? c.split(/->>?/).reduce<unknown>((x, k) => (x as Row | null | undefined)?.[k], r) : r[c])
export function makeTestDb(tables: Record<string, Row[]> = {}, unique: Record<string, string[][]> = {}): TestDb {
  const db: TestDb = {
    tables, unique, log: [],
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = []
      let op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select'
      let payload: Row | Row[] | null = null
      let lim: number | null = null
      let order: { col: string; asc: boolean } | null = null
      let returning = false
      let conflict: string[] | null = null
      const rowsOf = () => (db.tables[table] ??= [])
      const run = (): { data: unknown; error: { message: string; code?: string } | null } => {
        if (op === 'insert' || op === 'upsert') {
          const list = (Array.isArray(payload) ? payload : [payload]) as Row[]
          const made: Row[] = []
          for (const p of list) {
            if (op === 'upsert' && conflict) {
              const hit = rowsOf().find(r => conflict!.every(k => r[k] === p[k]))
              if (hit) { Object.assign(hit, p); made.push(hit); continue }
            }
            const row: Row = { id: p.id ?? 'id-' + (++seq), created_at: new Date().toISOString(), ...p }
            for (const key of db.unique[table] ?? []) {
              if (rowsOf().some(r => key.every(k => r[k] === row[k]))) return { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' } }
            }
            rowsOf().push(row); made.push(row)
          }
          db.log.push({ table, op, payload })
          return { data: returning ? made : null, error: null }
        }
        const hit = rowsOf().filter(r => filters.every(f => f(r)))
        if (op === 'update') {
          for (const r of hit) Object.assign(r, payload as Row)
          db.log.push({ table, op, payload })
          return { data: returning ? hit : null, error: null }
        }
        if (op === 'delete') {
          db.tables[table] = rowsOf().filter(r => !hit.includes(r))
          db.log.push({ table, op, payload: null })
          return { data: null, error: null }
        }
        let out = hit
        if (order) { const { col, asc } = order; out = [...out].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (asc ? 1 : -1)) }
        if (lim !== null) out = out.slice(0, lim)
        return { data: out, error: null, count: hit.length } as { data: unknown; error: null }
      }
      const q: Record<string, unknown> = {
        select: () => { if (op !== 'select') returning = true; return q },
        insert: (p: Row | Row[]) => { op = 'insert'; payload = p; return q },
        upsert: (p: Row | Row[], o?: { onConflict?: string }) => { op = 'upsert'; payload = p; conflict = o?.onConflict ? o.onConflict.split(',').map(x => x.trim()) : null; return q },
        update: (p: Row) => { op = 'update'; payload = p; return q },
        delete: () => { op = 'delete'; return q },
        // A JSON path (spec->a->>b) is read the way Postgres reads it.
        eq: (c: string, v: unknown) => { filters.push(r => at(r, c) === v); return q },
        match: (o: Row) => { filters.push(r => Object.entries(o).every(([k, x]) => r[k] === x)); return q },
        neq: (c: string, v: unknown) => { filters.push(r => r[c] !== v); return q },
        in: (c: string, v: unknown[]) => { filters.push(r => v.includes(r[c])); return q },
        is: (c: string, v: unknown) => { filters.push(r => (at(r, c) ?? null) === v); return q },
        not: (c: string, _o: string, v: unknown) => { filters.push(r => (r[c] ?? null) !== v); return q },
        gt: (c: string, v: string) => { filters.push(r => r[c] != null && String(r[c]) > v); return q },
        gte: (c: string, v: string) => { filters.push(r => r[c] != null && String(r[c]) >= v); return q },
        range: async (from: number, to: number) => { const r = run(); return { ...r, data: Array.isArray(r.data) ? r.data.slice(from, to + 1) : r.data } },
        like: (c: string, v: string) => { const re = new RegExp("^" + v.split("%").map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$"); filters.push(r => re.test(String(r[c] ?? ""))); return q },
        lt: (c: string, v: string) => { filters.push(r => r[c] != null && String(r[c]) < v); return q },
        lte: (c: string, v: string) => { filters.push(r => r[c] != null && String(r[c]) <= v); return q },
        contains: (c: string, v: Row) => { filters.push(r => Object.entries(v).every(([k, x]) => (r[c] as Row | undefined)?.[k] === x)); return q },
        order: (col: string, o?: { ascending?: boolean }) => { order = { col, asc: o?.ascending !== false }; return q },
        limit: (n: number) => { lim = n; return q },
        maybeSingle: async () => { const r = run(); const d = r.data as Row[] | null; return { data: Array.isArray(d) ? d[0] ?? null : d, error: r.error } },
        single: async () => { const r = run(); const d = r.data as Row[] | null; return { data: Array.isArray(d) ? d[0] ?? null : d, error: r.error } },
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
      }
      return q
    },
  }
  return db
}
