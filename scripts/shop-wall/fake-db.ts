// A pretend Supabase that sits behind fetch, so the real routes and the real client run unchanged.
// Two shops. Every ordinary table holds one row of each. The server key sees both, as it does live; a signed-in person sees only the shop they own,
// which is what the live row rules give them. So a route passes here only when its OWN check keeps the other shop out.
import { readFileSync } from 'node:fs'

export const SHOP_A = 'aaaaaaaa-0000-4000-8000-00000000000a', SHOP_B = 'bbbbbbbb-0000-4000-8000-00000000000b'
export const OWNER_A = 'aaaaaaaa-1111-4000-8000-00000000000a', OWNER_B = 'bbbbbbbb-1111-4000-8000-00000000000b', GONE = 'cccccccc-1111-4000-8000-00000000000c', MANAGER = 'eeeeeeee-1111-4000-8000-00000000000e', CASHIER = 'ffffffff-1111-4000-8000-00000000000f'
export const ROW_A = 'aaaaaaaa-2222-4000-8000-00000000000a', ROW_B = 'bbbbbbbb-2222-4000-8000-00000000000b'
export const SECRET_B = 'OTHER_SHOP_SECRET', SERVICE = 'service-key-for-probe'
type Row = Record<string, any>
const SCHEMA = JSON.parse(readFileSync('scripts/db-shape/schema.json', 'utf8')) as Record<string, { c?: string[] }>

export const people: Record<string, Row[]> = {
  businesses: [
    { id: SHOP_A, user_id: OWNER_A, slug: 'shop-a', name: 'Shop A', is_active: true, created_at: '2026-01-01T00:00:00Z' },
    { id: SHOP_B, user_id: OWNER_B, slug: 'shop-b', name: SECRET_B + '_name', is_active: true, created_at: '2026-01-01T00:00:00Z' },
  ],
  user_active_business: [{ id: '1', user_id: OWNER_A, business_id: SHOP_A }, { id: '2', user_id: OWNER_B, business_id: SHOP_B }, { id: '3', user_id: GONE, business_id: SHOP_B }, { id: '4', user_id: MANAGER, business_id: SHOP_B }, { id: '5', user_id: CASHIER, business_id: SHOP_B }],
  pos_users: [{ id: 'dddddddd-1111-4000-8000-00000000000c', business_id: SHOP_B, auth_user_id: GONE, user_id: null, role: 'manager', name: 'Removed', permissions: {}, is_active: false },
    { id: 'dddddddd-1111-4000-8000-00000000000e', business_id: SHOP_B, auth_user_id: MANAGER, user_id: null, role: 'manager', name: 'Manager', permissions: {}, is_active: true },
    { id: 'dddddddd-1111-4000-8000-00000000000f', business_id: SHOP_B, auth_user_id: CASHIER, user_id: null, role: 'cashier', name: 'Cashier', permissions: {}, is_active: true }],
}
export interface Touch { table: string; op: string; why: string }
export const touched: Touch[] = []

/** A believable value for a column or field, from its name. */
export function valueFor(k: string, shop: string, word?: string): any {
  const row = shop === SHOP_B ? ROW_B : ROW_A, secret = word ?? (shop === SHOP_B ? SECRET_B : 'MINE')
  if (/^(business_?id|bid|biz_?id|active_business_id|parent_account_id)$/i.test(k)) return shop
  if (/^(user_id|owner_id|auth_user_id|created_by)$/.test(k)) return shop === SHOP_B ? OWNER_B : OWNER_A
  if (/slug$/.test(k)) return shop === SHOP_B ? 'shop-b' : 'shop-a'
  if (/(^id$|_ids?$|Ids?$)/.test(k)) return /s$/.test(k) && !/_id$/.test(k) ? [row] : row
  if (/(_at|_date|date|_from|_to|^from$|^to$|^start|^end|week_start|expires)/.test(k)) return '2026-12-20T00:00:00.000Z'
  if (/^(is_|has_|can_|enabled|active|track_)/.test(k)) return true
  if (/(items|lines|tags|list|images|photos|days|products|rows|entries)$/.test(k)) return []
  if (/(amount|cents|price|total|qty|quantity|count|cost|rate|score|points|balance|hours|minutes|limit|number|percent|pct|level|position|order|lat|lng|units|stock)/.test(k)) return 1
  if (/^status$/.test(k)) return 'active'
  if (/(config|settings|metadata|payload|data|details|permissions|evidence)$/.test(k)) return { note: secret }
  return secret + '_' + k
}
const makeRow = (table: string, shop: string): Row => Object.fromEntries((SCHEMA[table]?.c ?? ['id', 'business_id', 'name']).map(k => [k, valueFor(k, shop)]))

/** PostgREST filters. Id and shop columns are honoured everywhere; other columns only on the people tables, so a made-up value cannot hide a leak. */
function passes(r: Row, k: string, raw: string, strict: boolean): boolean {
  const m = raw.match(/^(not\.)?(eq|neq|is|in|gt|gte|lt|lte|like|ilike|cs|cd|ov|fts|plfts|wfts|match|imatch)\.?([\s\S]*)$/); if (!m) return true
  const [, not, op, v] = m, col = k.split('.').pop()!
  if (!strict && !/(^id$|_id$)/.test(col)) return true
  if (k.includes('.') && col === 'business_id' && !(col in r)) return op !== 'eq' || v === (Object.values(r).includes(ROW_B) ? SHOP_B : SHOP_A)
  if (!(col in r)) return true
  const have = String(r[col])
  const hit = op === 'eq' ? have === v : op === 'in' ? v.replace(/^\(|\)$/g, '').split(',').map(x => x.replace(/^"|"$/g, '')).includes(have) : op === 'is' ? have === v || (v === 'null' && r[col] == null) : op === 'neq' ? have !== v : true
  return not ? !hit : hit
}
function orPasses(r: Row, raw: string, strict: boolean): boolean {
  return raw.replace(/^\(|\)$/g, '').split(/,(?![^(]*\))/).some(p => { const i = p.indexOf('.'); return i < 0 || (!strict && !/(^id$|_id$)/.test(p.slice(0, i))) || passes(r, p.slice(0, i), p.slice(i + 1), strict) })
}
const SKIP = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or', 'and'])
/** Embedded tables: `items:pos_sale_items(id, name)` comes back as that shop's rows. */
function embeds(select: string, shop: string): Row {
  const out: Row = {}; for (const m of select.matchAll(/(?:(\w+):)?(\w+)(?:!\w+)*\(/g)) { const t = m[2]; if (!SCHEMA[t]) continue; const row = people[t]?.find(r => (r.id === shop) || r.business_id === shop) ?? makeRow(t, shop); out[m[1] ?? t] = /s$/.test(t) && !/_id/.test(select.slice(0, m.index)) && t !== 'businesses' && t !== 'pos_sales' && t !== 'pos_products' ? [row] : row }
  return out
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

export function makeFetch(whoIs: () => string | null): typeof fetch {
  return (async (input: any, init: any = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? String(input)), h = new Headers(init.headers ?? input.headers ?? {}), method = (init.method ?? input.method ?? 'GET').toUpperCase()
    if (url.host !== 'probe.supabase.co') return json({})
    const server = (h.get('authorization') ?? '').includes(SERVICE)
    if (url.pathname.startsWith('/auth/')) { const u = whoIs(); return /user$/.test(url.pathname) ? (u ? json({ id: u, email: 'x@probe.test', aud: 'authenticated' }) : json({ msg: 'no session' }, 401)) : json({ users: [] }) }
    if (url.pathname.startsWith('/storage/')) return json(method === 'POST' && /list/.test(url.pathname) ? [] : { Key: 'x', signedURL: '/x' })
    const body = init.body ? JSON.parse(String(init.body)) : null, path = url.pathname.replace('/rest/v1/', '')
    if (path.startsWith('rpc/')) { const fn = path.slice(4); if (fn === 'rate_limit_hit') return json([{ allowed: true, current_count: 1, retry_after: 0 }]); if (server && JSON.stringify(body ?? {}).match(new RegExp(SHOP_B + '|' + ROW_B))) touched.push({ table: fn, op: 'rpc', why: JSON.stringify(body).slice(0, 160) }); return json(h.get('accept')?.includes('object') ? { note: SECRET_B } : []) }
    const table = path, strict = table in people, select = url.searchParams.get('select') ?? '*'
    let rows = strict ? people[table] : [makeRow(table, SHOP_A), makeRow(table, SHOP_B)]
    if (!server) { const u = whoIs(), mine = people.businesses.filter(b => b.user_id === u).map(b => b.id); rows = rows.filter(r => table === 'user_active_business' ? r.user_id === u : mine.includes(table === 'businesses' ? r.id : r.business_id)) }
    for (const [k, v] of url.searchParams) { if (!SKIP.has(k)) rows = rows.filter(r => passes(r, k, v, strict)); else if (k === 'or') rows = rows.filter(r => orPasses(r, v, strict)) }
    const isB = (r: Row) => r.business_id === SHOP_B || r.id === SHOP_B || r.id === ROW_B
    if (method === 'POST') {
      const list = ([] as Row[]).concat(body ?? [])
      if (server) for (const r of list) if (r.business_id === SHOP_B) touched.push({ table, op: 'insert', why: 'a row for the other shop' })
      const made = list.map(r => ({ id: ROW_A, ...r })); return h.get('accept')?.includes('object') ? json(made[0] ?? {}, 201) : json(h.get('prefer')?.includes('return=representation') ? made : [], 201)
    }
    if ((method === 'PATCH' || method === 'DELETE') && server && rows.some(isB)) touched.push({ table, op: method === 'PATCH' ? 'update' : 'delete', why: url.search.slice(0, 160) })
    if (method === 'PATCH' || method === 'DELETE') rows = rows.map(r => ({ ...r, ...(body ?? {}) }))
    const limit = Number(url.searchParams.get('limit') ?? 0), off = Number(url.searchParams.get('offset') ?? 0); let out = rows.slice(off, limit ? off + limit : undefined).map(r => ({ ...r, ...embeds(select, isB(r) ? SHOP_B : SHOP_A) }))
    // Only what was asked for, as the real one does.
    const top = select.replace(/\([^()]*(\([^()]*\)[^()]*)*\)/g, ''); if (!/(^|,)\s*\*/.test(top)) { const keys = top.split(',').map(x => x.trim().split('!')[0]).filter(Boolean); out = out.map(r => Object.fromEntries(keys.map(k => { const [as, col] = k.includes(':') ? k.split(':') : [k, k]; return [as.split('->')[0], r[as] ?? r[col] ?? null] }))) }
    if (h.get('accept')?.includes('vnd.pgrst.object')) return out.length === 1 ? json(out[0]) : json({ code: 'PGRST116', message: 'no rows', details: 'The result contains ' + out.length + ' rows' }, 406)
    return json(method === 'HEAD' ? null : out, 200, { 'content-range': `0-${Math.max(0, out.length - 1)}/${out.length}` })
  }) as typeof fetch
}
