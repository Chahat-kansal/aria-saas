/**
 * PARITY-11 — a tiny in-memory stand-in for supabaseAdmin used by the connector tests. Models only
 * what the connector code calls: select/eq/not/gte/lte/order/limit/maybeSingle, insert/upsert/update,
 * and rpc() (the three Vault functions, modelled with the SAME business-scoped lookup as the SQL in
 * ddl-pack 09). Every write and rpc is recorded so a test can assert what was — and was not — sent.
 */
type Row = Record<string, unknown>

export function makeConnectorDb() {
  const tables: Record<string, Row[]> = {}
  const writes: Array<{ table: string; op: string; row: unknown }> = []
  const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = []
  /** vault.secrets: name → secret (name = conn:<business>:<key>:<kind>, as in the SQL). */
  const vault = new Map<string, string>()
  let seq = 0

  const get = (r: Row, c: string): unknown => {
    const m = /^(\w+)->>(\w+)$/.exec(c)
    if (m) return (r[m[1]] as Row | undefined)?.[m[2]]
    return r[c]
  }

  function from(table: string) {
    tables[table] ??= []
    const filters: Array<(r: Row) => boolean> = []
    let op: 'select' | 'update' | 'insert' | 'upsert' = 'select'
    let payload: Row | Row[] | null = null
    let lim: number | null = null
    let onConflict: string[] = []
    const exec = () => {
      if (op === 'select') {
        const all = tables[table].filter(r => filters.every(f => f(r)))
        return { data: lim !== null ? all.slice(0, lim) : all, error: null, count: all.length }
      }
      if (op === 'update') {
        const hit = tables[table].filter(r => filters.every(f => f(r)))
        for (const r of hit) Object.assign(r, payload)
        writes.push({ table, op, row: payload })
        return { data: hit, error: null }
      }
      const rows = (Array.isArray(payload) ? payload : [payload]) as Row[]
      const out: Row[] = []
      for (const row of rows) {
        writes.push({ table, op, row })
        const existing = op === 'upsert' && onConflict.length ? tables[table].find(r => onConflict.every(k => r[k] === row[k])) : undefined
        if (existing) { Object.assign(existing, row); out.push(existing) } else {
          const created = { id: row.id ?? `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, ...row }
          tables[table].push(created); out.push(created)
        }
      }
      return { data: out, error: null }
    }
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (c: string, v: unknown) => { filters.push(r => get(r, c) === v); return q },
      neq: (c: string, v: unknown) => { filters.push(r => get(r, c) !== v); return q },
      not: (c: string, o: string, v: unknown) => { if (o === 'is' && v === null) filters.push(r => r[c] != null); return q },
      gte: (c: string, v: unknown) => { filters.push(r => String(r[c]) >= String(v)); return q },
      lte: (c: string, v: unknown) => { filters.push(r => String(r[c]) <= String(v)); return q },
      in: (c: string, vs: unknown[]) => { filters.push(r => vs.includes(get(r, c))); return q },
      order: () => q,
      limit: (n: number) => { lim = n; return q },
      update: (row: Row) => { op = 'update'; payload = row; return q },
      insert: (row: Row | Row[]) => { op = 'insert'; payload = row; return q },
      upsert: (row: Row | Row[], o?: { onConflict?: string }) => { op = 'upsert'; payload = row; onConflict = (o?.onConflict ?? '').split(',').filter(Boolean); return q },
      maybeSingle: async () => { const r = exec(); const d = Array.isArray(r.data) ? r.data[0] ?? null : r.data; return { data: d, error: null } },
      single: async () => { const r = exec(); const d = Array.isArray(r.data) ? r.data[0] ?? null : r.data; return { data: d, error: d ? null : { message: 'no rows' } } },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(exec()).then(res, rej),
    }
    return q
  }

  async function rpc(fn: string, args: Record<string, unknown>) {
    rpcs.push({ fn, args })
    const b = String(args.p_business_id), k = String(args.p_integration_key)
    const row = (tables.pos_oauth_integrations ?? []).find(r => r.business_id === b && r.integration_key === k)
    if (fn === 'aria_connector_secret_put') {
      if (!row) return { data: null, error: { message: 'no connection row for this business' } }
      vault.set(`conn:${b}:${k}:${args.p_kind}`, String(args.p_secret))
      row[`${args.p_kind === 'access' ? 'access_token' : args.p_kind === 'refresh' ? 'refresh_token' : 'extra'}_secret_id`] = `vault-${b}-${k}-${args.p_kind}`
      return { data: `vault-${b}-${k}-${args.p_kind}`, error: null }
    }
    if (fn === 'aria_connector_secret_get') return { data: vault.get(`conn:${b}:${k}:${args.p_kind}`) ?? null, error: null }
    if (fn === 'aria_connector_secret_drop') {
      let n = 0
      for (const kind of ['access', 'refresh', 'extra']) if (vault.delete(`conn:${b}:${k}:${kind}`)) n++
      return { data: n, error: null }
    }
    if (fn === 'rate_limit_hit') return { data: [{ allowed: true, retry_after: 0, current_count: 1 }], error: null }
    return { data: null, error: { message: 'unknown rpc ' + fn } }
  }

  return { client: { from, rpc }, tables, writes, rpcs, vault }
}
