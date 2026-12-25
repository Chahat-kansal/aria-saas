/**
 * TEAM-2 — the small database the batch B tests run against (tests only; nothing in the app imports it). It refuses what the live one
 * refuses, read from production on 23-24 Dec 2026: columns that do not exist, CHECK values, and second rows under a unique key.
 */
export type Row = Record<string, unknown>
export const db = { t: {} as Record<string, Row[]>, n: 0, files: new Map<string, unknown>(), /** a table whose reads and writes fail, as when the connection drops */ down: '' }
const COLUMNS: Record<string, string> = {
  staff_messages: 'id business_id sender_id recipient_id subject body is_broadcast read_at created_at thread_id audience_tag_id scheduled_for sent_at held_reason override_reason source_lang safety_class',
  staff_message_reads: 'id business_id message_id staff_member_id lang_delivered read_at', message_translations: 'id message_id lang body engine created_at', translation_cache: 'id source_hash target_lang body engine hit_count created_at',
  team_kudos: 'id business_id from_staff_id to_staff_id shift_date created_at', team_mood: 'id business_id week_start score created_at', team_poll_votes: 'id business_id poll_id staff_member_id option_key created_at',
  shift_swaps: 'id business_id requester_id target_id shift_date status notes created_at',
  staff_members: 'id business_id first_name last_name preferred_name date_of_birth personal_email mobile emergency_contact_name emergency_contact_phone emergency_contact_relationship position employment_type status pay_rate_cents superannuation_rate tax_file_number bank_account_name bank_bsb bank_account_number custom_fields created_at updated_at user_id pos_staff_id portal_enabled color bank_account tax_free_threshold name preferred_language staff_member_skills',
}
const UNIQUE: Record<string, string[][]> = { staff_message_reads: [['message_id', 'staff_member_id']], message_translations: [['message_id', 'lang']], translation_cache: [['source_hash', 'target_lang']], team_kudos: [['business_id', 'from_staff_id', 'shift_date']], team_poll_votes: [['poll_id', 'staff_member_id']] }
const CHECKS: Record<string, Record<string, unknown[]>> = { team_mood: { score: [1, 2, 3, 4] }, shift_swaps: { status: ['pending', 'approved', 'declined'] } }
const has = (hay: unknown, needle: unknown): boolean => Array.isArray(needle) ? Array.isArray(hay) && needle.every(n => hay.some(x => has(x, n)))
  : needle && typeof needle === 'object' ? !!hay && typeof hay === 'object' && Object.entries(needle).every(([k, v]) => has((hay as Row)[k], v)) : hay === needle
const parts = (e: string) => { const out: string[] = []; let d = 0, cur = ''; for (const ch of e) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur); cur = '' } else cur += ch } if (cur) out.push(cur); return out }
function clause(e: string): (r: Row) => boolean {
  const g = /^(and|or)\(([\s\S]*)\)$/.exec(e)
  if (g) { const inner = parts(g[2]).map(clause); return r => (g[1] === 'or' ? inner.some(t => t(r)) : inner.every(t => t(r))) }
  const [k, o, ...rest] = e.split('.'), v = rest.join('.')
  if (o === 'is') return r => (r[k] ?? null) === null
  if (o === 'eq') return r => String(r[k]) === v
  if (o === 'gte') return r => r[k] != null && String(r[k]) >= v
  if (o === 'gt') return r => r[k] != null && String(r[k]) > v
  if (o === 'not') { const list = v.replace(/^in\.\(|\)$/g, '').split(','); return r => r[k] != null && !list.includes(String(r[k])) }
  throw new Error('test db: unknown or() clause ' + e)
}
export function from(table: string) {
  const tests: Array<(r: Row) => boolean> = []
  let op = 'select', payload: Row[] = [], max = Infinity, head = false, conflict = '', ignore = false, bad = '', order: { k: string; up: boolean } | null = null
  const rows = () => (db.t[table] ??= [])
  const refuse = (p: Row) => {
    for (const k of Object.keys(p)) if (COLUMNS[table] && !COLUMNS[table].split(' ').includes(k)) return `column "${k}" of relation "${table}" does not exist`
    for (const [k, ok] of Object.entries(CHECKS[table] ?? {})) if (k in p && !ok.includes(p[k])) return `violates check constraint "${table}_${k}_check"`
    return null
  }
  const run = () => {
    if (table === db.down) return { data: null, error: { message: 'connection lost', code: '08006' } }
    const why = bad || (op === 'select' || op === 'delete' ? null : payload.map(refuse).find(Boolean))
    if (why) return { data: null, error: { message: why, code: '42703' } }
    if (op === 'insert' || op === 'upsert') {
      const out: Row[] = []
      for (const p of payload) {
        const keys = [['id'], ...(UNIQUE[table] ?? []), ...(conflict ? [conflict.split(',')] : [])], same = rows().find(r => keys.some(ks => ks.every(k => p[k] !== undefined && r[k] === p[k])))
        if (same && op === 'insert') return { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' } }
        if (same) { if (!ignore) Object.assign(same, p); continue }
        const add = { id: `n${++db.n}`, created_at: new Date(Date.parse('2026-12-23T03:00:00Z') + db.n * 1000).toISOString(), ...p }; rows().push(add); out.push({ ...add })
      }
      return { data: out, error: null }
    }
    let hit = rows().filter(r => tests.every(t => t(r)))
    if (op === 'update') hit.forEach(r => Object.assign(r, payload[0]))
    if (op === 'delete') db.t[table] = rows().filter(r => !hit.includes(r))
    if (order) { const { k, up } = order; hit = [...hit].sort((a, b) => String(a[k] ?? '').localeCompare(String(b[k] ?? '')) * (up ? 1 : -1)) }
    return head ? { data: null, count: hit.length, error: null } : { data: hit.slice(0, max).map(r => ({ ...r })), error: null }
  }
  const q: Record<string, unknown> = {}, t = (f: (r: Row) => boolean) => { tests.push(f); return q }
  q.select = (_c?: string, o?: { head?: boolean }) => { if (o?.head) head = true; return q }
  q.order = (k: string, o?: { ascending?: boolean }) => { order ??= { k, up: o?.ascending !== false }; q.range = () => q; return q }
  q.limit = (n: number) => { max = n; return q }
  q.eq = (k: string, v: unknown) => t(r => r[k] === v); q.neq = (k: string, v: unknown) => t(r => r[k] !== v); q.in = (k: string, v: unknown[]) => t(r => v.includes(r[k])); q.is = (k: string, v: unknown) => t(r => (r[k] ?? null) === v)
  q.not = (k: string, o: string, v: string) => t(r => (o === 'is' ? (r[k] ?? null) !== null : o === 'like' ? !String(r[k]).startsWith(v.replace(/%$/, '')) : true))
  q.or = (e: string) => { const any = parts(e).map(clause); return t(r => any.some(x => x(r))) }
  q.gte = (k: string, v: string) => t(r => String(r[k]) >= v); q.lte = (k: string, v: string) => t(r => r[k] != null && String(r[k]) <= v); q.lt = (k: string, v: string) => t(r => r[k] != null && String(r[k]) < v)
  q.contains = (k: string, v: unknown) => { if (typeof v !== 'string') { bad = 'invalid input syntax for type json'; return q } const want = JSON.parse(v) as unknown; return t(r => has(r[k], want)) }
  for (const m of ['insert', 'update', 'delete']) q[m] = (p?: Row | Row[]) => { op = m; payload = Array.isArray(p) ? p : [p ?? {}]; return q }
  q.upsert = (p: Row | Row[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) => { op = 'upsert'; payload = Array.isArray(p) ? p : [p]; conflict = o?.onConflict ?? ''; ignore = !!o?.ignoreDuplicates; return q }
  q.maybeSingle = async () => { const r = run(); return r.error ? r : { data: (r.data as Row[])[0] ?? null, error: null } }
  q.single = q.maybeSingle
  q.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no)
  return q
}
export const storage = { from: () => ({ upload: async (p: string, b: unknown) => { db.files.set(p, b); return { error: null } }, download: async (p: string) => ({ data: db.files.get(p) ?? null, error: db.files.has(p) ? null : { message: 'not found' } }), createSignedUrl: async (p: string) => ({ data: db.files.has(p) ? { signedUrl: 'https://signed/' + p } : null, error: null }) }) }
export const B = 'b1'
export function seed() {
  const p = (id: string, first: string, last: string, user: string | null, more: Row = {}): Row => ({ id, business_id: B, first_name: first, last_name: last, preferred_name: null, user_id: user, portal_enabled: !!user && user !== 'owner1', status: 'active', custom_fields: {}, pos_staff_id: null, employment_type: 'casual', pay_rate_cents: 3000, color: '#111111', ...more })
  db.n = 0; db.files.clear()
  db.t = { businesses: [{ id: B, timezone: 'Australia/Melbourne', user_id: 'owner1', name: 'Sip', owner_name: 'Olive Owner' }], staff_members: [p('s1', 'Sam', 'Lee', 'u1'), p('s2', 'Alex', 'Wu', 'u2'), p('s3', 'Kim', 'Ng', 'u3'), p('own', 'Olive', 'Owner', 'owner1')] }
}
