/**
 * TILL-FIX-1 — a small Supabase fake that REMEMBERS: rows inserted are found by later reads, unique
 * keys collide with 23505, filters filter. For tests about doing a thing twice. Test-only.
 */
type Row = Record<string, unknown>
type Err = { message: string; code?: string } | null
export interface MemoryDb { tables: Record<string, Row[]>; client: { from: (t: string) => unknown; rpc: (fn: string, a: Row) => unknown }; failNext: Record<string, string>; rpcs: Array<{ fn: string; args: Row }> }

export function memoryDb(tables: Record<string, Row[]>, unique: Record<string, string[][]> = {}): MemoryDb {
  let n = 0
  const db: MemoryDb = { tables, failNext: {}, rpcs: [], client: null as never }
  const from = (t: string) => {
    tables[t] ??= []
    const tests: Array<(r: Row) => boolean> = []
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select', payload: Row | Row[] = {}, head = false, max = Infinity
    const run = (): { data: Row[]; error: Err; count: number } => {
      const failure = db.failNext[t + '.' + op]
      if (failure) { delete db.failNext[t + '.' + op]; return { data: [], error: { message: failure }, count: 0 } }
      if (op === 'insert') {
        const rows = (Array.isArray(payload) ? payload : [payload]).map(r => ({ id: `${t}-${++n}`, ...r }))
        for (const r of rows as Row[]) for (const cols of [['id'], ...(unique[t] ?? [])]) {
          if (cols.every(c => r[c] != null) && tables[t].some(x => cols.every(c => x[c] === r[c]))) return { data: [], error: { message: 'duplicate key value', code: '23505' }, count: 0 }
        }
        tables[t].push(...rows)
        return { data: rows, error: null, count: rows.length }
      }
      const hit = tables[t].filter(r => tests.every(f => f(r)))
      if (op === 'update') hit.forEach(r => Object.assign(r, payload))
      if (op === 'delete') tables[t] = tables[t].filter(r => !hit.includes(r))
      return { data: hit.slice(0, max).map(r => ({ ...r })), error: null, count: hit.length }
    }
    const q: Record<string, unknown> = {
      select: (_c?: string, o?: { head?: boolean }) => { head = !!o?.head; return q },
      insert: (p: Row | Row[]) => { op = 'insert'; payload = p; return q },
      update: (p: Row) => { op = 'update'; payload = p; return q },
      delete: () => { op = 'delete'; return q },
      eq: (c: string, v: unknown) => { tests.push(r => r[c] === v); return q },
      neq: (c: string, v: unknown) => { tests.push(r => r[c] !== v); return q },
      in: (c: string, v: unknown[]) => { tests.push(r => v.includes(r[c])); return q },
      is: (c: string, v: unknown) => { tests.push(r => (r[c] ?? null) === v); return q },
      not: (c: string, o: string, v: unknown) => { tests.push(r => (o === 'is' ? (r[c] ?? null) !== v : r[c] !== v)); return q },
      order: () => q, limit: (k: number) => { max = k; return q },
      maybeSingle: async () => { const r = run(); return { data: r.data[0] ?? null, error: r.error } },
      single: async () => { const r = run(); return { data: r.data[0] ?? null, error: r.error ?? (r.data[0] ? null : { message: 'no rows' }) } },
      then: (a: (v: unknown) => unknown, b?: (e: unknown) => unknown) => Promise.resolve().then(run).then(r => ({ ...r, data: head ? null : r.data })).then(a, b),
    }
    return q
  }
  db.client = {
    from,
    rpc: (fn, args) => {
      db.rpcs.push({ fn, args })
      const p = Promise.resolve({ data: null, error: null })
      return Object.assign(p, { maybeSingle: () => p })
    },
  }
  return db
}
