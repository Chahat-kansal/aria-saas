/**
 * TILL-FIX-1 — a small Supabase fake that REMEMBERS: rows inserted are found by later reads, unique
 * keys collide with 23505, filters filter. For tests about doing a thing twice. Test-only.
 */
type Row = Record<string, unknown>
type Err = { message: string; code?: string } | null
export interface MemoryDb { tables: Record<string, Row[]>; client: { from: (t: string) => unknown; rpc: (fn: string, a: Row) => unknown }; failNext: Record<string, string>; rpcs: Array<{ fn: string; args: Row }>; /** Give a function a body: what the real one does to the rows. */ rpc: Record<string, (args: Row, tables: Record<string, Row[]>) => unknown> }

export function memoryDb(tables: Record<string, Row[]>, unique: Record<string, string[][]> = {}): MemoryDb {
  let n = 0
  const db: MemoryDb = { tables, failNext: {}, rpcs: [], rpc: {}, client: null as never }
  const from = (t: string) => {
    tables[t] ??= []
    const tests: Array<(r: Row) => boolean> = []
    let op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select', keep = false, payload: Row | Row[] = {}, head = false, max = Infinity
    let by: { c: string; up: boolean } | null = null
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
      if (op === 'upsert') { // on the id: existing rows are updated, or left alone with ignoreDuplicates (and then not returned)
        const out: Row[] = []
        for (const r of (Array.isArray(payload) ? payload : [payload])) {
          const was = tables[t].find(x => x.id === r.id)
          if (was && keep) continue
          if (was) out.push(Object.assign(was, r)); else { const row = { id: `${t}-${++n}`, ...r }; tables[t].push(row); out.push(row) }
        }
        return { data: out, error: null, count: out.length }
      }
      const hit = tables[t].filter(r => tests.every(f => f(r)))
      if (op === 'update') hit.forEach(r => Object.assign(r, payload))
      if (op === 'delete') tables[t] = tables[t].filter(r => !hit.includes(r))
      if (by) { const { c, up } = by; hit.sort((a, b) => String(a[c] ?? '').localeCompare(String(b[c] ?? '')) * (up ? 1 : -1)) }
      return { data: hit.slice(0, max).map(r => ({ ...r })), error: null, count: hit.length }
    }
    const q: Record<string, unknown> = {
      select: (_c?: string, o?: { head?: boolean }) => { head = !!o?.head; return q },
      insert: (p: Row | Row[]) => { op = 'insert'; payload = p; return q },
      upsert: (p: Row | Row[], o?: { ignoreDuplicates?: boolean }) => { op = 'upsert'; payload = p; keep = !!o?.ignoreDuplicates; return q },
      update: (p: Row) => { op = 'update'; payload = p; return q },
      delete: () => { op = 'delete'; return q },
      eq: (c: string, v: unknown) => { tests.push(r => r[c] === v); return q },
      match: (o: Row) => { tests.push(r => Object.entries(o).every(([c, v]) => r[c] === v)); return q },
      neq: (c: string, v: unknown) => { tests.push(r => r[c] !== v); return q },
      in: (c: string, v: unknown[]) => { tests.push(r => v.includes(r[c])); return q },
      is: (c: string, v: unknown) => { tests.push(r => (r[c] ?? null) === v); return q },
      not: (c: string, o: string, v: unknown) => { tests.push(r => (o === 'is' ? (r[c] ?? null) !== v : r[c] !== v)); return q },
      lt: (c: string, v: unknown) => { tests.push(r => (Number.isFinite(Number(v)) ? Number(r[c] ?? 0) < Number(v) : String(r[c] ?? '') < String(v))); return q },
      contains: (c: string, v: Row) => { tests.push(r => Object.entries(v).every(([k, x]) => (r[c] as Row | null)?.[k] === x)); return q },
      gt: (c: string, v: unknown) => { tests.push(r => (typeof v === 'number' ? Number(r[c] ?? 0) > v : String(r[c] ?? '') > String(v))); return q },
      gte: (c: string, v: unknown) => { tests.push(r => (typeof v === 'number' ? Number(r[c] ?? 0) >= v : String(r[c] ?? '') >= String(v))); return q },
      lte: (c: string, v: unknown) => { tests.push(r => (typeof v === 'number' ? Number(r[c] ?? 0) <= v : String(r[c] ?? '') <= String(v))); return q },
      like: (c: string, v: string) => { const t = v.replace(/%$/, ''); tests.push(r => String(r[c] ?? '').startsWith(t)); return q },
      ilike: (c: string, v: string) => { const t = v.replace(/%/g, '').toLowerCase(); tests.push(r => String(r[c] ?? '').toLowerCase().includes(t)); return q },
      // a.eq.1,b.is.null and and(a.is.null,b.lte.x) — a value may hold dots (a time does)
      or: (expr: string) => {
        const parts: string[] = []; let depth = 0, at = 0
        for (let i = 0; i <= expr.length; i++) { const ch = expr[i]; if (ch === '(') depth++; else if (ch === ')') depth--; else if (i === expr.length || (ch === ',' && !depth)) { parts.push(expr.slice(at, i)); at = i + 1 } }
        const one = (r: Row, p: string): boolean => {
          if (p.startsWith('and(')) return p.slice(4, -1).split(',').every(x => one(r, x))
          const [c, o, ...rest] = p.split('.'), v = rest.join('.')
          return o === 'is' ? r[c] == null : o === 'lte' ? String(r[c] ?? '') <= v : o === 'in' ? v.slice(1, -1).split(',').includes(String(r[c])) : String(r[c]) === v
        }
        tests.push(r => parts.some(p => one(r, p))); return q
      },
      range: (a: number, b: number) => { max = b - a + 1; return a === 0 ? q : { ...q, then: (f: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(f) } },
      order: (c: string, o?: { ascending?: boolean }) => { by ??= { c, up: o?.ascending !== false }; return q }, limit: (k: number) => { max = k; return q },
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
      let out: { data: unknown; error: Err }
      try { out = { data: db.rpc[fn]?.(args, tables) ?? null, error: null } } catch (e) { out = { data: null, error: { message: (e as Error).message } } }
      const p = Promise.resolve(out)
      return Object.assign(p, { maybeSingle: () => p })
    },
  }
  return db
}
