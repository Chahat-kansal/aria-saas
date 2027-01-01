// PHONE-PASS — a pretend Supabase for looking at real screens with no real data.
//   node scripts/phone-pass/fake-supabase.mjs [port]
// Speaks enough PostgREST + GoTrue for the app: it returns ONLY the columns a route selects, rejects a column the
// live table does not have (42703 / PGRST204), a value its CHECK refuses (23514) and a missing required value (23502),
// and keeps writes in memory, so a save that never reads back shows up here the way it does for the owner.
// Nothing leaves the machine. Rows are invented from the column names; no customer data is involved.
//   POST /__mode {"mode":"full"|"empty"}   GET /__log   POST /__reset
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BIZ, USER, OUTLET, OVERRIDES as SMALL, FIXED_TABLES } from './fixtures.mjs'
// SHOP=big — the 35-person store in big-shop.mjs is laid over the small cafe. Nothing set = the small cafe, exactly as before.
const BIG = process.env.SHOP === 'big' ? await import('./big-shop.mjs') : null
const OVERRIDES = BIG ? { ...SMALL, ...BIG.overrides } : SMALL

const here = p => fileURLToPath(new URL(p, import.meta.url))
const TYPES = JSON.parse(readFileSync(here('./column-types.json'), 'utf8'))
const SHAPE = JSON.parse(readFileSync(here('../db-shape/schema.json'), 'utf8'))
// DDL=drafts — the drafted, not applied, schema files are added (ddl-drafts.mjs). Nothing set = the tables as production has them.
const DDL = process.env.DDL === 'drafts' ? 'drafts' : 'today', DEFAULTS = {
  // What production gives a row that does not say (26_availability_requests.sql): approved, and nobody has decided it. Never a made-up answer.
  staff_availability: { status: 'approved', decided_by: null, decided_at: null },
  ...(DDL === 'drafts' ? (await import('./ddl-drafts.mjs')).addDrafts(TYPES, SHAPE) : {}),
}
const PORT = Number(process.argv[2] ?? 54399)
const DAY = 86400000
let mode = 'full', db = {}, log = []

const typeOf = {}
for (const [t, g] of Object.entries(TYPES)) { typeOf[t] = {}; for (const [ty, cs] of Object.entries(g)) for (const c of cs) typeOf[t][c] = ty.replace('!', '') }

const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
export const uuid = (t, i) => { const h = hash(t).toString(16).padStart(8, '0'); return `${h}-0000-4000-8000-${String(i + 1).padStart(12, '0')}` }
const FIRST = ['Aashi', 'Alexandria', 'Ben', 'Chloe', 'Dimitrios', 'Emily', 'Farah', 'Giuseppe', 'Hannah', 'Isaac', 'Jo', 'Katherine', 'Liam', 'Meet']
const LAST = ['Gupta', 'Papadopoulos-Montgomery', 'Lee', 'Nguyen', 'Karagiannopoulos', 'Smith', 'Rahman', 'Di Bartolomeo', 'O’Shaughnessy', 'Tan', 'Wu', 'Featherstonehaugh', 'Brown', 'Patel']
const THINGS = ['Flat White', 'Smashed Avocado on Sourdough with Whipped Feta and Dukkah', 'Almond Croissant', 'Iced Long Black', 'House-Made Granola with Seasonal Fruit', 'Banana Bread', 'Chai Latte', 'Bacon & Egg Roll', 'Single Origin Beans 1kg', 'Oat Milk 1L Carton', 'Sparkling Water', 'Sauvignon Blanc 750ml', 'Lemon Tart', 'Kids Hot Chocolate']
const SENT = ['Morning trade is up on last week.', 'Oat milk will run out before Saturday at the current rate, so order two cartons with the Thursday delivery.', 'No action needed.', 'Three regulars have not been back in 30 days. A short message with a free coffee may bring them in.']
const pick = (a, i) => a[i % a.length]
const jwt = o => [{ alg: 'HS256', typ: 'JWT' }, o].map(x => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.') + '.stub'

function value(t, c, i, now) {
  const ty = typeOf[t][c], ck = SHAPE[t]?.ck?.[c]
  if (c === 'id' && ty === 'uuid') return uuid(t, i)
  if (c === 'business_id' || c.endsWith('_business_id')) return BIZ
  if (c === 'user_id' || c === 'owner_id' || c === 'created_by_user') return USER
  if (c === 'outlet_id') return OUTLET
  if (/^(deleted|archived|voided|cancelled|revoked|dismissed|rolled_back|reverted|resolved|superseded)_(at|by)$/.test(c) || c === 'deleted_reason') return null
  if (ck && ty === 'text') return ck[i % ck.length]
  if (ty === 'uuid') {
    for (const [ft, fks] of Object.entries(SHAPE[t]?.fk ?? {})) if (fks.some(f => f[0] === c)) return ft === 'auth.users' ? USER : ft === t ? null : uuid(ft, i % 12)
    return uuid(c, i)
  }
  if (ty === 'bool') return !/voided|refund|blocked|is_test|is_internal|incognito|deleted|hidden|archived|training/.test(c) && (/active|enabled|visible|available/.test(c) || i % 3 !== 0)
  // 22:30 UTC is 09:30 the NEXT day in Melbourne: a raw slice of it shows the wrong day and the wrong hour.
  const future = /expires|valid_until|scheduled|due|next_|expected|eta|ends_at|_until|trial/.test(c)
  if (ty === 'timestamptz') return new Date(Math.floor(now / DAY) * DAY - (future ? -(i + 1) : i + 1) * DAY + 22.5 * 3600000 + i * 7 * 60000).toISOString().replace('Z', '+00:00')
  if (ty === 'date') return new Date(now + (future || /end/.test(c) ? i : /booking|start|event|shift/.test(c) ? i - 2 : -i) * DAY).toISOString().slice(0, 10)
  if (ty === 'time') return `${String(8 + (i % 9)).padStart(2, '0')}:30:00`
  if (/^(int|float|numeric)/.test(ty)) {
    if (/pct|percent|rate$|score|confidence|probability/.test(c)) return /confidence|probability/.test(c) ? 0.72 : /_cents/.test(c) ? 3500 : (i * 13) % 100
    if (/lat$|latitude/.test(c)) return -37.81
    if (/lng$|lon$|longitude/.test(c)) return 144.96
    if (/day_of_week|weekday|dow/.test(c)) return i % 7
    if (/_cents$/.test(c)) return 1250 + i * 98765
    if (/rating|stars/.test(c)) return 1 + (i % 5)
    if (/hour/.test(c)) return i % 2 ? 7.5 : 8
    if (/minutes|count|qty|quantity|points|stock|units|visits|size|days|stamps|order|index|position/.test(c)) return 3 + i * 17
    if (/year/.test(c)) return 2026
    return ty === 'numeric' ? Number((12.5 + i * 1234.56).toFixed(2)) : 3 + i * 11
  }
  if (ty === 'jsonb') return /items|lines|tags|steps|list|history|options|bullets|messages|shifts|products|recipients|channels|sections|checks|checklist|answers|photos|hours$/.test(c) ? [] : {}
  if (ty.startsWith('_')) return ty === '_text' ? ['regular', 'weekend brunch'] : []
  if (ty !== 'text' && ty !== 'varchar') return null
  if (/first_name/.test(c)) return pick(FIRST, i)
  if (/last_name/.test(c)) return pick(LAST, i)
  if (/email/.test(c)) return pick(FIRST, i).toLowerCase() + '.' + pick(LAST, i).toLowerCase().replace(/[^a-z]/g, '') + '@example.com'
  if (/phone|mobile/.test(c)) return '0400 000 ' + String(100 + i)
  if (/url|image|photo|logo|avatar|link|website/.test(c)) return null
  if (/token|secret|hash|stripe|xero|square|lightspeed|shopify|payment_intent|_key$|external/.test(c)) return null
  if (/colou?r/.test(c)) return pick(['#2D5240', '#7FB897', '#B45309', '#1D4ED8'], i)
  if (/(customer|staff|owner|employee|user|author|contact|visitor|sender|guest|recipient|cashier|driver)_?(name|label)?$/.test(c) || (c === 'name' && /customer|staff|client|contact|user/.test(t))) return pick(FIRST, i) + ' ' + pick(LAST, i)
  if (/supplier|vendor/.test(c) || (c === 'name' && /supplier/.test(t))) return pick(['Bidfood', 'Alexandria Fresh Produce & Gourmet Provisions Pty Ltd', 'Padre Coffee', 'Fonterra Dairy'], i)
  if (/sku|barcode|code|number|reference|ref$/.test(c)) return 'A-' + String(100234 + i * 77)
  if (/status/.test(c)) return pick(['active', 'pending', 'completed'], i)
  if (/category/.test(c)) return pick(['Coffee', 'Breakfast & Brunch Specials', 'Retail', 'Bakery'], i)
  if (/name|title|label|product|item/.test(c)) return pick(THINGS, i)
  if (/type|kind|source|channel|method|platform|frequency|unit|currency|timezone|industry/.test(c)) return pick(['card', 'cash', 'online'], i)
  if (/description|body|content|message|summary|reason|notes?|text|recommendation|comment|narrative|insight|detail|caption|reply|bio/.test(c)) return pick(SENT, i)
  return null
}
function rowsOf(t) {
  if (db[t]) return db[t]
  if (t === 'business_bank_details') return (db[t] = []) // no business has told us its account yet
  if (DEFAULTS[t]) { const d = DEFAULTS[t]; delete DEFAULTS[t]; const rows = rowsOf(t); DEFAULTS[t] = d; for (const r of rows) for (const [c, v] of Object.entries(d)) r[c] = v; return rows }
  if (mode === 'empty' && !FIXED_TABLES.includes(t)) return (db[t] = [])
  const o = OVERRIDES[t], now = Date.now(), n = o?.count ?? 14, out = []
  // A table the big shop gives whole: its rows as they are, and nothing made up. A column it does not name is empty (false where the table needs a yes or no).
  if (typeof o?.rows === 'function') return (db[t] = o.rows(now).map(r => { for (const k of Object.keys(r)) if (!(k in typeOf[t])) console.log('FIXTURE column not in table', t, k); return { ...Object.fromEntries(Object.entries(TYPES[t]).flatMap(([ty, cs]) => cs.map(c => [c, ty === 'bool!' ? false : null]))), ...r } }))
  for (let i = 0; i < n; i++) {
    const r = {}; for (const c of Object.keys(typeOf[t] ?? {})) r[c] = value(t, c, i, now)
    const extra = typeof o?.row === 'function' ? o.row(i, now) : (o?.row ?? {})
    for (const k of Object.keys(extra)) if (!(k in r)) console.log('FIXTURE column not in table', t, k)
    out.push({ ...r, ...extra })
  }
  return (db[t] = out)
}

const split = s => { const out = []; let d = 0, q = false, cur = ''; for (const ch of s) { if (ch === '"') q = !q; if (!q && ch === '(') d++; if (!q && ch === ')') d--; if (ch === ',' && !d && !q) { out.push(cur); cur = '' } else cur += ch } if (cur) out.push(cur); return out }
const unq = s => s.replace(/^"|"$/g, '')
class PgError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code } }
const needCol = (t, c) => { const base = c.split('->')[0]; if (!typeOf[t]) throw new PgError(404, 'PGRST205', `Could not find the table 'public.${t}' in the schema cache`); if (!(base in typeOf[t])) throw new PgError(400, '42703', `column ${t}.${base} does not exist`) }
const cell = (r, c) => { const [b, ...p] = c.split(/->>?/); return p.reduce((v, k) => (v == null ? v : v[k]), r[b]) }
const norm = v => { if (typeof v === 'string' && /^\d{4}-\d\d-\d\d[T ]/.test(v)) return Date.parse(v.replace(' ', '+')) || Date.parse(v); if (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v)) return v; if (v !== '' && v != null && !isNaN(v) && typeof v !== 'boolean') return Number(v); return typeof v === 'boolean' ? String(v) : v }
function cmp(a, b) { a = norm(a); b = norm(b); if (typeof a !== typeof b) { if (typeof a === 'string' && typeof b === 'number' && /^\d{4}-/.test(a)) a = Date.parse(a); else if (typeof b === 'string' && typeof a === 'number' && /^\d{4}-/.test(b)) b = Date.parse(b); else { a = String(a); b = String(b) } } return a < b ? -1 : a > b ? 1 : 0 }
const holds = (hay, needle) => Array.isArray(needle) ? Array.isArray(hay) && needle.every(n => hay.some(x => holds(x, n))) : needle && typeof needle === 'object' ? !!hay && typeof hay === 'object' && Object.entries(needle).every(([k, v]) => holds(hay[k], v)) : hay === needle
function test(t, r, c, expr) {
  needCol(t, c)
  const m = expr.match(/^(not\.)?([a-z]+)(?:\([a-z]+\))?\.([\s\S]*)$/); if (!m) return true
  const [, not, op, raw] = m, v = cell(r, c)
  let ok = true
  if (op === 'is') ok = raw === 'null' ? v == null : String(v) === raw
  else if (op === 'in') ok = split(raw.slice(1, -1)).map(unq).some(x => v != null && cmp(v, x) === 0)
  // TEAM-2 — `cs` on a json value is a real containment test (the clock looks a tap up by its id inside `allowances`); anything else stays "matches".
  else if (op === 'cs' && /^jsonb?$/.test(typeOf[t][c.split('->')[0]] ?? '')) { let want; try { want = JSON.parse(raw) } catch { throw new PgError(400, '22P02', `invalid input syntax for type json: ${raw.slice(0, 40)}`) } ok = holds(v, want) }
  else if (op === 'cs' || op === 'cd' || op === 'ov') ok = true
  else if (op === 'like' || op === 'ilike') ok = v != null && new RegExp('^' + unq(raw).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[%*]/g, '[\\s\\S]*') + '$', op === 'ilike' ? 'i' : '').test(String(v))
  else if (op === 'fts' || op === 'plfts' || op === 'wfts') ok = true
  else if (v == null) ok = false
  else { const k = cmp(v, unq(raw)); ok = { eq: k === 0, neq: k !== 0, gt: k > 0, gte: k >= 0, lt: k < 0, lte: k <= 0 }[op] ?? true }
  return not ? !ok : ok
}
function logic(t, r, kind, body) {
  const parts = split(body.replace(/^\(|\)$/g, '')).map(p => {
    const l = p.match(/^(not\.)?(or|and)(\([\s\S]*\))$/)
    if (l) { const v = logic(t, r, l[2], l[3]); return l[1] ? !v : v }
    const k = p.indexOf('.'); return test(t, r, p.slice(0, k), p.slice(k + 1))
  })
  return kind === 'or' ? parts.some(Boolean) : parts.every(Boolean)
}
function related(t, name, hint) {
  const f = SHAPE[t]?.fk?.[name]; if (f) return { table: name, col: (f.find(x => x.includes(hint)) ?? f[0])[0], many: false }
  for (const [ft, fks] of Object.entries(SHAPE[t]?.fk ?? {})) if (fks.some(x => x[0] === name || x[1] === name)) return { table: ft, col: fks.find(x => x.includes(name))[0], many: false }
  const b = SHAPE[name]?.fk?.[t]; if (b) return { table: name, col: (b.find(x => x.includes(hint)) ?? b[0])[0], many: true }
  throw new PgError(400, 'PGRST200', `Could not find a relationship between '${t}' and '${name}' in the schema cache`)
}
function project(t, r, sel) {
  const out = {}
  for (let p of split(sel || '*')) {
    p = p.trim(); if (!p) continue
    const e = p.match(/^(?:([\w]+):)?([\w]+)(?:!([\w]+))?(?:!(\w+))?\s*\(([\s\S]*)\)$/)
    if (e) {
      const rel = related(t, e[2], e[3]), key = e[1] ?? e[2]
      if (!typeOf[rel.table]) { out[key] = null; continue }
      const rows = rel.many ? rowsOf(rel.table).filter(x => x[rel.col] === r.id).slice(0, 4) : rowsOf(rel.table).filter(x => x.id === r[rel.col]).slice(0, 1)
      if (/^count\b/.test(e[5])) { out[key] = [{ count: rows.length }]; continue }
      if (!rows.length) project(rel.table, {}, e[5]) // still checks the column names
      out[key] = rel.many ? rows.map(x => project(rel.table, x, e[5])) : rows[0] ? project(rel.table, rows[0], e[5]) : null
      continue
    }
    if (p === '*') { Object.assign(out, r); continue }
    const a = p.match(/^(?:(\w+):)?([^:]+?)(?:::\w+)?$/), c = a?.[2] ?? p
    if (/\.(sum|avg|count|max|min)\(\)$|^count\(\)$/.test(p)) { out.count = 0; continue }
    needCol(t, c); out[a?.[1] ?? c.split(/->>?/).pop()] = cell(r, c) ?? null
  }
  return out
}
const SKIP = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'])
function find(t, q) {
  const all = rowsOf(t)
  const go = r => { for (const [k, v] of q) { if (SKIP.has(k)) continue; if (k === 'or' || k === 'and') { if (!logic(t, r, k, v)) return false } else if (k.includes('.')) continue; else if (!test(t, r, k, v)) return false } return true }
  if (!all.length) go(Object.fromEntries(Object.keys(typeOf[t]).map(c => [c, null])))
  const rows = all.filter(go)
  for (const o of split(q.get('order') ?? '').reverse()) { const [c, ...f] = o.split('.'); if (c.includes('(')) continue; needCol(t, c); const s = f.includes('desc') ? -1 : 1; rows.sort((a, b) => a[c] == null ? 1 : b[c] == null ? -1 : s * cmp(a[c], b[c])) }
  return rows
}
function checkRow(t, r, insert) {
  for (const k of Object.keys(r)) {
    if (!(k in typeOf[t])) throw new PgError(400, 'PGRST204', `Could not find the '${k}' column of '${t}' in the schema cache`)
    const ck = SHAPE[t]?.ck?.[k]; if (ck && r[k] != null && !ck.includes(r[k])) throw new PgError(400, '23514', `new row for relation "${t}" violates check constraint on "${k}": ${r[k]}`)
    if (typeOf[t][k] === 'uuid' && r[k] != null && !/^[0-9a-f-]{36}$/i.test(r[k])) throw new PgError(400, '22P02', `invalid input syntax for type uuid: "${r[k]}"`)
  }
  for (const k of SHAPE[t]?.req ?? []) if (k !== 'id' && ((insert || k in r)) && r[k] == null) throw new PgError(400, '23502', `null value in column "${k}" of relation "${t}" violates not-null constraint`)
}
const blank = t => Object.fromEntries(Object.entries(typeOf[t]).map(([c, ty]) => [c, c === 'id' ? uuid(t + '-new', rowsOf(t).length + log.length) : c === 'status' ? (SHAPE[t]?.ck?.status?.[0] ?? 'active') : c === 'is_active' ? true : /^(created|updated|fired)_at$/.test(c) ? new Date().toISOString() : ty === 'bool' ? false : null]))

let reads = []
const user = { id: USER, aud: 'authenticated', role: 'authenticated', email: 'owner@example.com', email_confirmed_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', app_metadata: { provider: 'email' }, user_metadata: { full_name: 'Sam Owner' }, factors: [], identities: [] }
// TEAM-8 — a second person, for checks where the manager and the staff member must be two logins: GET /__session?as=manager.
// When a login began is in its token, as the real server writes it (`iat`, `amr`).
const born = () => { const at = Math.floor(Date.now() / 1000); return { aal: 'aal1', iat: at, amr: [{ method: 'password', timestamp: at }] } }, issued = new Set()
const MANAGER = { ...user, id: '99999999-9999-4999-8999-999999999999', email: 'manager@example.com' }, managerSession = () => ({ ...session(900), access_token: jwt({ sub: MANAGER.id, role: 'authenticated', email: MANAGER.email, exp: 4102444800, session_id: uuid('session', 900), ...born() }), refresh_token: 'stub-manager', user: MANAGER })
const subOf = req => { try { return JSON.parse(Buffer.from(String(req.headers.authorization ?? '').replace(/^Bearer /, '').split('.')[1], 'base64url').toString()).sub ?? null } catch { return null } }
export const session = (n = 0) => (issued.add(uuid('session', n)), { access_token: jwt({ sub: USER, role: 'authenticated', email: user.email, exp: 4102444800, session_id: uuid('session', n), ...born() }), token_type: 'bearer', expires_in: 3600000, expires_at: 4102444800, refresh_token: n ? 'stub-' + n : 'stub', user })
// TEAM-8 — signing out ends the session behind the token (one phone), or every session (scope=global), and an ended one is refused, as the real server does.
let ended = new Set()
const sessionOf = req => { try { return JSON.parse(Buffer.from(String(req.headers.authorization ?? '').replace(/^Bearer /, '').split('.')[1], 'base64url').toString()).session_id ?? null } catch { return null } }
const isEnded = id => !!id && ended.has(id)

const files = new Map()
let live = [], dropNext = 0
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), path = url.pathname
  const chunks = []; for await (const c of req) chunks.push(c)
  const cors = { 'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
  const send = (s, b, h = {}) => { res.writeHead(s, { 'content-type': 'application/json', ...cors, ...h }); res.end(b === undefined ? '' : JSON.stringify(b)) }
  if (req.method === 'OPTIONS') return send(204)
  let body = null; try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null } catch { /* a file upload */ }
  if (path === '/__mode') { mode = body.mode; db = {}; log = []; return send(200, { mode }) }
  // The rate limiter's store: always room left. The built app refuses everyone when it has none.
  if (path.startsWith('/__limiter')) { const one = { result: [99, 100] }; return send(200, Array.isArray(body?.[0]) ? body.map(() => one) : one) }
  if (path === '/__reset') { db = {}; log = []; ended = new Set(); issued.clear(); return send(200, {}) }
  // TEAM-8 — a pretend counter store for the app's rate limiter, which in a production build refuses every public address when it has none. It always says "allowed".
  if (path.startsWith('/__redis')) { const one = c => ({ result: /^eval/i.test(String(c?.[0])) ? [99, 100] : /^(script|ping|set)$/i.test(String(c?.[0])) ? 'OK' : null }); return send(200, Array.isArray(body?.[0]) ? body.map(one) : one(body)) }
  if (path === '/__reads') { const r = reads; reads = []; return send(200, r) } // SPEED-2: every read since it was last asked
  if (path.startsWith('/rest/v1/') && /^(GET|HEAD)$/.test(req.method)) reads.push(path.slice(9) + '?' + (url.searchParams.get('select') ?? '').slice(0, 60))
  if (path === '/__live') { const l = live; live = []; dropNext = Number(url.searchParams.get('drop')) || 0; return send(200, l) }
  if (path === '/__log') return send(200, log)
  if (path === '/__session') return send(200, url.searchParams.get('as') === 'manager' ? managerSession() : session(Number(url.searchParams.get('n')) || 0))
  if (path === '/__columns') return send(200, { ddl: DDL, columns: Object.keys(typeOf[url.searchParams.get('table')] ?? {}) })
  if (path === '/__shop') return send(200, BIG ? BIG.bigShop(Date.now()).key : { shop: 'small' })
  if (path.startsWith('/auth/v1/logout')) { const id = sessionOf(req); if (id === uuid('session', 900)) ended.add(id); else if (url.searchParams.get('scope') === 'global' || !url.searchParams.get('scope')) for (const x of issued) ended.add(x); else if (id) ended.add(id); return send(204) }
  if (path.startsWith('/auth/v1/user')) return isEnded(sessionOf(req)) ? send(403, { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }) : send(200, subOf(req) === MANAGER.id ? MANAGER : user)
  if (path.startsWith('/auth/v1/token')) return ended.has(uuid('session', Number(/^stub-(\d+)$/.exec(body?.refresh_token ?? '')?.[1]) || 0)) && body?.refresh_token !== 'stub-manager' ? send(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }) : send(200, body?.refresh_token === 'stub-manager' ? managerSession() : session())
  if (path.startsWith('/auth/v1/admin/users')) return send(200, path.split('/').length > 5 ? user : { users: [user] })
  if (path.startsWith('/auth/v1')) return send(200, {})
  // MS-BRAND — a public file that was stored can be opened again; anything else answers as before.
  const kept = path.startsWith('/storage/v1/object/') ? path.replace(/^\/storage\/v1\/object\/(public\/)?/, '') : ''
  if (kept && req.method === 'POST' && !path.includes('/sign/')) { const raw = Buffer.concat(chunks), at = raw.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47])); files.set(kept, at >= 0 ? raw.subarray(at) : raw); return send(200, { Key: kept, Id: kept }) }
  if (kept && req.method === 'GET' && files.has(kept)) { res.writeHead(200, { 'content-type': 'image/png', ...cors }); return res.end(files.get(kept)) }
  if (path.startsWith('/storage/v1')) return send(200, req.method === 'GET' ? [] : { signedURL: '/none', Key: 'none' })
  if (!path.startsWith('/rest/v1/')) return send(404, {})
  const t = path.slice(9), q = url.searchParams, one = (req.headers.accept ?? '').includes('pgrst.object')
  try {
    if (t.startsWith('rpc/')) { log.push({ rpc: t.slice(4), body });
      // EXTERNAL-LINKS — the one function a booking is saved through: the same columns, one row back.
      if (t === 'rpc/confirm_booking_atomic') { const b = Object.fromEntries(Object.entries(body).map(([k, v]) => [k.slice(2), v]).filter(([k]) => k in typeOf.bookings)); checkRow('bookings', b, true); const r = { ...blank('bookings'), ...b, status: 'confirmed', booking_token: 'tok' + (rowsOf('bookings').length + 1) }; rowsOf('bookings').push(r); return send(200, r) }
      // TILL-EIGHT-1 — the three functions stock moves through. They did nothing here, so no flow could see stock change.
      if (/^rpc\/(in|de)crement_numeric$|^rpc\/set_numeric$/.test(t)) { const r = rowsOf(body.p_table).find(x => x.id === body.p_id); if (r) { const was = Number(r[body.p_column]) || 0; r[body.p_column] = t === 'rpc/set_numeric' ? Number(body.p_value) : t === 'rpc/increment_numeric' ? was + Number(body.p_amount) : Math.max(0, was - Number(body.p_amount)) } return send(200, r ? r[body.p_column] : null) }
      return send(200, t === 'rpc/rate_limit_hit' ? [{ allowed: true, current_count: 1, retry_after: 0 }] : []) }
    if (!typeOf[t]) throw new PgError(404, 'PGRST205', `Could not find the table 'public.${t}' in the schema cache`)
    let rows
    if (req.method === 'POST') {
      rows = (Array.isArray(body) ? body : [body]).map(b => {
        checkRow(t, b, true)
        const keys = (q.get('on_conflict') ?? '').split(',').filter(Boolean), ex = /resolution=/.test(req.headers.prefer ?? '') ? rowsOf(t).find(r => (keys.length ? keys : ['id']).every(k => b[k] != null && r[k] === b[k])) : null
        if (ex) return Object.assign(ex, b)
        const r = { ...blank(t), ...DEFAULTS[t], ...b }; rowsOf(t).push(r); return r
      })
    } else if (req.method === 'PATCH') { checkRow(t, body, false); rows = find(t, q); rows.forEach(r => Object.assign(r, body)) }
    else if (req.method === 'DELETE') { rows = find(t, q); db[t] = rowsOf(t).filter(r => !rows.includes(r)) }
    else rows = find(t, q)
    if (req.method !== 'GET' && req.method !== 'HEAD') log.push({ write: req.method, table: t, n: rows.length, body })
    const total = rows.length, off = Number(q.get('offset') ?? 0), lim = q.get('limit')
    rows = rows.slice(off, lim ? off + Number(lim) : 1000 + off)
    const probe = Object.fromEntries(Object.keys(typeOf[t]).map(c => [c, null])); project(t, probe, q.get('select') ?? '*')
    const out = rows.map(r => project(t, r, q.get('select') ?? '*'))
    const range = { 'content-range': `${out.length ? `${off}-${off + out.length - 1}` : '*'}/${total}` }
    if (req.method === 'HEAD') { res.writeHead(200, { ...cors, ...range }); return res.end() }
    if (req.method !== 'GET' && !/return=representation/.test(req.headers.prefer ?? '')) return send(req.method === 'POST' ? 201 : 204, undefined, range)
    if (one) return out.length === 1 ? send(200, out[0], range) : send(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${out.length} rows` })
    return send(req.method === 'POST' ? 201 : 200, out, range)
  } catch (e) {
    const err = { error: `${req.method} ${t}`, code: e.code ?? 'STUB', message: e.message, query: url.search.slice(0, 300) }
    log.push(err); console.log(JSON.stringify(err))
    return send(e.status ?? 500, { code: e.code ?? 'STUB', message: e.message, details: null, hint: null })
  }
})
if (BIG) { const bad = BIG.checkShape(); if (bad.length) { console.log('BIG SHOP does not fit the tables:\n' + bad.join('\n')); process.exit(1) } const k = BIG.bigShop().key; console.log(`big shop: ${k.people} people, ${k.shifts_this_week} shifts and ${k.open_shifts} open in the week of ${k.week_start}, ${k.timesheets} clock records, ${k.sales_rows} sales`) }
// CANOPY-MIRROR-1 — live messages between browsers: joins (a JSON list) and broadcasts (supabase-js 2.0.0's binary frames). /__live counts them.
{ const { WebSocketServer } = await import('ws'), rooms = new Map(), hub = new WebSocketServer({ server, maxPayload: 256 * 1024 })
  hub.on('connection', ws => { ws.on('message', (raw, binary) => {
    if (binary) { // kind 3, five lengths, how the payload is written; then join ref, ref, topic, event, extras, payload
      const [, jl, rl, tl, el, ml, enc] = raw; let at = 7 + jl + rl; const topic = raw.subarray(at, at += tl), event = raw.subarray(at, at += el), body = raw.subarray(at + ml)
      live.push({ event: event.toString(), size: body.length, body: body.toString().slice(0, 300) }); if (dropNext > 0 && event.toString() === 'shop') { dropNext--; return }
      const out = Buffer.concat([Buffer.from([4, tl, el, 0, enc]), topic, event, body]); for (const o of rooms.get(topic.toString()) ?? []) if (o !== ws) o.send(out); return
    }
    let v; try { v = JSON.parse(raw.toString()) } catch { return }
    const [join, ref, topic, event] = v, ok = () => ws.send(JSON.stringify([join, ref, topic, 'phx_reply', { status: 'ok', response: { postgres_changes: [] } }]))
    if (event === 'phx_join') { if (!rooms.has(topic)) rooms.set(topic, new Set()); rooms.get(topic).add(ws) } else if (event === 'phx_leave') rooms.get(topic)?.delete(ws)
    ok()
  }); ws.on('close', () => { for (const r of rooms.values()) r.delete(ws) }) }) }
server.listen(PORT, '127.0.0.1', () => console.log('fake supabase on ' + PORT))
