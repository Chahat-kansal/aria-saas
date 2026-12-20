/**
 * PARITY-9 — an in-memory stand-in for the admin client with the write paths the sharing code uses
 * (insert → select → single, update → eq → select → single, count head). TEST/EVAL ONLY: nothing in
 * the app imports it. It also enforces the live aria_shares CHECKs that matter to these tests
 * (link ⇒ viewer + no email; invite ⇒ email; role list), so a test cannot pass by writing a row the
 * real table would reject.
 */
type Row = Record<string, unknown>

export interface ShareFakeDb { tables: Record<string, Row[]>; fail: Set<string>; from(t: string): unknown }

let seq = 0
const uuid = () => '00000000-0000-4000-8000-' + String(++seq).padStart(12, '0')

function checkShareRow(r: Row): string | null {
  if (!['viewer', 'commenter', 'editor'].includes(String(r.role))) return 'aria_shares_role_check'
  if (r.mode === 'link' && (r.role !== 'viewer' || r.invitee_email != null)) return 'aria_shares_link_is_viewer'
  if (r.mode === 'invite' && !r.invitee_email) return 'aria_shares_invite_has_email'
  if (!/^[0-9a-f]{64}$/.test(String(r.token_sha256))) return 'aria_shares_token_sha256_check'
  if ((r.revoked_at == null) !== (r.revoked_by == null)) return 'aria_shares_revoke_pair'
  return null
}

export function makeShareFakeDb(tables: Record<string, Row[]> = {}, opts: { fail?: string[] } = {}): ShareFakeDb {
  const db: ShareFakeDb = {
    tables, fail: new Set(opts.fail ?? []),
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = []
      let op: 'select' | 'insert' | 'update' = 'select'
      let payload: Row | null = null
      let head = false, wantCount = false
      let lim: number | null = null
      let order: { col: string; asc: boolean } | null = null
      const list = () => (db.tables[table] ??= [])
      const run = (): { data: Row[] | null; count: number | null; error: { message: string } | null } => {
        if (db.fail.has(table)) return { data: null, count: null, error: { message: 'fake: ' + table + ' unavailable' } }
        if (op === 'insert') {
          const row: Row = { id: uuid(), created_at: new Date().toISOString(), access_count: 0, revoked_at: null, revoked_by: null, accepted_at: null, last_accessed_at: null, ...payload }
          if (table === 'aria_shares') { const bad = checkShareRow(row); if (bad) return { data: null, count: null, error: { message: 'violates check constraint "' + bad + '"' } } }
          list().push(row)
          return { data: [row], count: null, error: null }
        }
        let rows = list().filter(r => filters.every(f => f(r)))
        if (op === 'update') {
          for (const r of rows) {
            const next = { ...r, ...payload }
            if (table === 'aria_shares') { const bad = checkShareRow(next); if (bad) return { data: null, count: null, error: { message: 'violates check constraint "' + bad + '"' } } }
            Object.assign(r, payload)
          }
          return { data: rows, count: null, error: null }
        }
        if (order) { const { col, asc } = order; rows = [...rows].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (asc ? 1 : -1)) }
        const n = rows.length
        if (lim != null) rows = rows.slice(0, lim)
        return { data: head ? null : rows, count: wantCount ? n : null, error: null }
      }
      const q: Record<string, unknown> = {
        select: (_c?: string, o?: { count?: string; head?: boolean }) => { if (op === 'select') { head = !!o?.head; wantCount = o?.count === 'exact' } return q },
        insert: (row: Row) => { op = 'insert'; payload = row; return q },
        update: (row: Row) => { op = 'update'; payload = row; return q },
        eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return q },
        is: (c: string, v: unknown) => { filters.push(r => (v === null ? r[c] == null : r[c] === v)); return q },
        gt: (c: string, v: string) => { filters.push(r => r[c] != null && String(r[c]) > v); return q },
        order: (col: string, o?: { ascending?: boolean }) => { order = { col, asc: o?.ascending !== false }; return q },
        limit: (n: number) => { lim = n; return q },
        maybeSingle: async () => { const r = run(); return { data: r.data ? r.data[0] ?? null : null, error: r.error } },
        single: async () => { const r = run(); if (r.error) return { data: null, error: r.error }; const d = r.data ?? []; return d.length === 1 ? { data: d[0], error: null } : { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } } },
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
      }
      return q
    },
  }
  return db
}
