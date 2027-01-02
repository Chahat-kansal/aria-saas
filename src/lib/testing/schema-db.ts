import { loadSchema, type Schema } from '../../../scripts/db-shape/scan'

/**
 * BROKEN-WRITES-1 — an in-memory supabase-js stand-in that answers like the REAL tables do: an unknown
 * column, a value a CHECK refuses, a missing NOT NULL column or a conflict target with no index each come
 * back as { error }, exactly the answers the code under test used to drop. The rules are the live schema
 * snapshot (scripts/db-shape/schema.json), so a test here cannot pass on a column that does not exist.
 */
type Row = Record<string, unknown>
type Result = { data: unknown; error: { code: string; message: string } | null; count?: number | null }
const err = (code: string, message: string): Result => ({ data: null, error: { code, message }, count: null })

export interface SchemaDb {
  tables: Record<string, Row[]>
  /** Force the next matching call to fail: 'table:insert' etc. */
  fail: Record<string, string>
  calls: Array<{ table: string; op: string; payload?: unknown }>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  storage: any
}

let shared: Schema | null = null

export function schemaDb(seed: Record<string, Row[]> = {}): SchemaDb {
  const schema = (shared ??= loadSchema())
  let seq = 0
  const db: SchemaDb = { tables: {}, fail: {}, calls: [], from, storage: null }
  for (const [t, rows] of Object.entries(seed)) db.tables[t] = rows.map(r => ({ id: `${t}-${++seq}`, ...r }))

  function checkRow(table: string, row: Row, insert: boolean): Result | null {
    const t = schema[table]
    for (const [k, v] of Object.entries(row)) {
      if (!t.c.includes(k)) return err('PGRST204', `Could not find the '${k}' column of '${table}' in the schema cache`)
      const allowed = t.ck?.[k]
      if (allowed && v != null && !allowed.includes(String(v))) return err('23514', `new row for relation "${table}" violates check constraint on ${k}: ${String(v)}`)
    }
    if (insert) for (const c of t.req) if (row[c] == null) return err('23502', `null value in column "${c}" of relation "${table}" violates not-null constraint`)
    return null
  }

  function from(table: string) {
    const t = schema[table]
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select'
    let payload: Row[] = []
    let patch: Row = {}
    let conflict: string[] = ['id']
    let returning = false
    let single: 'one' | 'maybe' | null = null
    let countOnly = false
    let limit = Infinity
    let offset = 0
    let bad: Result | null = t ? null : err('42P01', `relation "public.${table}" does not exist`)
    const tests: Array<(r: Row) => boolean> = []

    const col = (name: string): string => {
      const base = name.split('->')[0].split('.')[0]
      if (t && !name.includes('.') && !t.c.includes(base)) bad ??= err('42703', `column ${table}.${base} does not exist`)
      return name
    }
    const read = (r: Row, name: string): unknown => {
      if (!name.includes('->')) return r[name]
      const v = name.split(/->>?/).reduce<unknown>((x, k) => (x as Row | null)?.[k], r)
      // ->> is text in Postgres: a stored true is compared as 'true'.
      return /->>[^>]*$/.test(name) && (typeof v === 'boolean' || typeof v === 'number') ? String(v) : v
    }
    const cmp = (name: string, f: (v: unknown) => boolean) => { col(name); tests.push(r => (name.includes('.') ? true : f(read(r, name)))); return q }

    function run(): Result {
      db.calls.push({ table, op, payload: op === 'update' ? patch : payload })
      if (db.fail[`${table}:${op}`]) return err('XX000', db.fail[`${table}:${op}`])
      if (bad) return bad
      const rows = (db.tables[table] ??= [])
      let out: Row[]
      if (op === 'insert' || op === 'upsert') {
        if (op === 'upsert') {
          const want = [...conflict].sort().join(',')
          const ok = (t.uq ?? []).some(d => { const m = d.match(/^\(([^()]*)\)( NULLS NOT DISTINCT)?$/); return !!m && m[1].split(',').map(x => x.trim()).sort().join(',') === want })
          if (!ok) return err('42P10', 'there is no unique or exclusion constraint matching the ON CONFLICT specification')
        }
        for (const r of payload) { const e = checkRow(table, r, true); if (e) return e }
        out = payload.map(r => {
          const old = op === 'upsert' ? rows.find(x => conflict.every(c => x[c] === r[c])) : undefined
          if (old) return Object.assign(old, r)
          const row = { id: `${table}-${++seq}`, created_at: new Date().toISOString(), ...r }
          rows.push(row)
          return row
        })
      } else {
        out = rows.filter(r => tests.every(f => f(r)))
        if (op === 'update') { const e = checkRow(table, patch, false); if (e) return e; out.forEach(r => Object.assign(r, patch)) }
        if (op === 'delete') db.tables[table] = rows.filter(r => !out.includes(r))
      }
      if (op !== 'select' && !returning) return { data: null, error: null }
      const list = out.slice(offset, offset + limit).map(r => ({ ...r }))
      if (countOnly) return { data: null, error: null, count: out.length }
      if (single) {
        if (list.length > 1 || (single === 'one' && list.length === 0)) return err('PGRST116', `JSON object requested, ${list.length} rows returned`)
        return { data: list[0] ?? null, error: null }
      }
      return { data: list, error: null, count: out.length }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const q: any = {
      select(sel?: string, opts?: { head?: boolean }) {
        if (op !== 'select') returning = true
        countOnly = !!opts?.head
        // Embeds are left to the static scan; plain columns are checked here.
        for (const c of (sel ?? '*').replace(/[\w:!]+\([^()]*(\([^()]*\)[^()]*)*\)/g, '').split(',').map(x => x.trim()).filter(Boolean)) {
          const real = c.includes(':') && !c.includes('::') ? c.split(':')[1] : c
          if (real !== '*') col(real)
        }
        return q
      },
      insert(p: Row | Row[]) { op = 'insert'; payload = Array.isArray(p) ? p : [p]; return q },
      upsert(p: Row | Row[], o?: { onConflict?: string }) { op = 'upsert'; payload = Array.isArray(p) ? p : [p]; if (o?.onConflict) conflict = o.onConflict.split(',').map(x => x.trim()); return q },
      update(p: Row) { op = 'update'; patch = p; return q },
      delete() { op = 'delete'; return q },
      eq: (c: string, v: unknown) => cmp(c, x => x === v),
      neq: (c: string, v: unknown) => cmp(c, x => x !== v),
      gt: (c: string, v: never) => cmp(c, x => x != null && (x as never) > v),
      gte: (c: string, v: never) => cmp(c, x => x != null && (x as never) >= v),
      lt: (c: string, v: never) => cmp(c, x => x != null && (x as never) < v),
      lte: (c: string, v: never) => cmp(c, x => x != null && (x as never) <= v),
      in: (c: string, v: unknown[]) => cmp(c, x => v.includes(x)),
      is: (c: string, v: unknown) => cmp(c, x => (x ?? null) === v),
      not: (c: string, _o: string, v: unknown) => cmp(c, x => (x ?? null) !== v),
      like: (c: string, v: string) => cmp(c, x => new RegExp('^' + v.split('%').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$').test(String(x ?? ''))),
      ilike: (c: string, v: string) => cmp(c, x => new RegExp('^' + v.split('%').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i').test(String(x ?? ''))),
      contains: (c: string, v: unknown[]) => cmp(c, x => v.every(i => (x as unknown[] | null)?.includes(i))),
      // The simple form only: a.eq.1,b.is.null
      or: (expr: string) => {
        const parts = expr.split(',').map(x => x.split('.'))
        parts.forEach(([c]) => col(c))
        tests.push(r => parts.some(([c, o, v]) => o === 'is' ? (r[c] ?? null) === null : o === 'gt' ? Number(r[c] ?? 0) > Number(v) : String(r[c]) === v))
        return q
      },
      order: (c: string) => { col(c); return q },
      limit: (n: number) => { limit = n; return q },
      range: (a: number, b: number) => { offset = a; limit = b - a + 1; return q },
      single: () => { single = 'one'; return q },
      maybeSingle: () => { single = 'maybe'; return q },
      then: (ok: (r: Result) => unknown, no?: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
    }
    return q
  }
  return db
}
