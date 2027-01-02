// SHOP-WALL (M81) — can anyone open another shop? Calls EVERY route in the app, asking for shop B, as:
//   ownerA   the owner of a different shop
//   removed  a manager shop B has switched off, whose browser still has shop B open
//   cashier  a manager shop B changed to cashier, who still has their login
//   nobody   not signed in
//   manager  a working manager of shop B. Allowed in, except to what roles.json keeps for the owner.
//   ownerB   shop B's own owner. The control: what this one reaches is what the others could have reached, so it says how much was really tested.
// A route fails when shop B's words come back, or the server changes one of shop B's rows.
//   npx vitest run --config scripts/shop-wall/vitest.config.mts            (ONLY=pos/menu for one folder)
// Writes /tmp/shop-wall.json. ok.json lists the routes that answer for shop B on purpose, each with its reason.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { CASHIER, GONE, MANAGER, OWNER_A, OWNER_B, ROW_B, SECRET_B, SERVICE, SHOP_B, makeFetch, touched, valueFor } from './fake-db'

const now = vi.hoisted(() => ({ who: null as string | null, fetch: null as any }))
Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: 'https://probe.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: SERVICE, NEXT_PUBLIC_APP_URL: 'https://x.test', ARIA_MASTER_ENCRYPTION_KEY: 'a'.repeat(64), CRON_SECRET: 'not-this' })
now.fetch = makeFetch(() => now.who); globalThis.fetch = now.fetch
vi.mock('@/lib/supabase-server', async () => { const { createClient } = await import('@supabase/supabase-js'); return { createServerSupabaseClient: () => { const c = createClient('https://probe.supabase.co', 'anon', { global: { fetch: (...a: [any, any]) => now.fetch(...a) }, auth: { persistSession: false, autoRefreshToken: false } }); (c.auth as any).getUser = async () => now.who ? { data: { user: { id: now.who, email: 'x@probe.test' } }, error: null } : { data: { user: null }, error: { message: 'no session' } }; (c.auth as any).getSession = async () => ({ data: { session: now.who ? { user: { id: now.who }, access_token: 'x' } : null }, error: null }); return c } } })
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined, getAll: () => [], set: () => {}, delete: () => {}, has: () => false }), headers: () => new Headers({ host: 'x.test' }) }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {}, ipAddress: () => '1.1.1.1', geolocation: () => ({}) }))

/** What the caller sends: shop B's ids, but its own words, so getting them back is not a leak. */
const asked = (k: string) => valueFor(k, SHOP_B, 'SENT')

/** A body the route's own schema accepts, with shop B's ids wherever an id goes. */
function sample(s: any, key = ''): any {
  const d = s?._def; if (!d) return asked(key)
  switch (d.typeName) {
    case 'ZodObject': return Object.fromEntries(Object.entries(s.shape).map(([k, v]) => [k, sample(v, k)]))
    case 'ZodOptional': case 'ZodNullable': case 'ZodDefault': case 'ZodCatch': case 'ZodReadonly': case 'ZodBranded': return sample(d.innerType ?? d.type, key)
    case 'ZodEffects': return sample(d.schema, key)
    case 'ZodArray': return [sample(d.type, key.replace(/s$/, ''))]
    case 'ZodEnum': return d.values[0]
    case 'ZodNativeEnum': return Object.values(d.values)[0]
    case 'ZodLiteral': return d.value
    case 'ZodBoolean': return true
    case 'ZodNumber': return Math.max(1, ...d.checks.filter((c: any) => c.kind === 'min').map((c: any) => c.value))
    case 'ZodUnion': case 'ZodDiscriminatedUnion': { const o = [...(d.options?.values?.() ?? d.options)]; return sample(o[0], key) }
    case 'ZodRecord': return {}
    case 'ZodString': { const v = asked(key); const c = d.checks.map((x: any) => x.kind); return c.includes('uuid') ? (/business/.test(key) ? SHOP_B : ROW_B) : c.includes('email') ? 'b@probe.test' : c.includes('url') ? 'https://x.test/a' : typeof v === 'string' ? v : String(Array.isArray(v) ? v[0] : typeof v === 'object' ? 'x' : v) }
    default: return asked(key)
  }
}
vi.mock('@/lib/api/validate', async real => {
  const m = await real<any>(), one = (raw: any, s: any) => { const r = s.safeParse(raw); if (r.success) return { data: { ...sample(s), ...r.data } }; const made = { ...(raw ?? {}), ...sample(s) }, r2 = s.safeParse(made); return { data: r2.success ? r2.data : made } }
  return { ...m, validateBody: async (q: Request, s: any) => one(await q.json().catch(() => ({})), s), validateOptionalBody: async (q: Request, s: any) => one(await q.json().catch(() => ({})), s), parseBody: async (q: Request, s: any) => ({ ok: true, ...one(await q.json().catch(() => ({})), s) }) }
})
void z

const API = 'src/app/api', only = process.env.ONLY ?? '', [part, parts] = (process.env.PART ?? '0/1').split('/').map(Number)
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name === 'route.ts' ? [path.join(d, e.name)] : [])
const files = walk(API).sort().filter(f => f.includes(only)).filter((_, i) => i % parts === part)
const OK = JSON.parse(readFileSync('scripts/shop-wall/ok.json', 'utf8')) as Record<string, string>

it('nobody opens another shop', async () => {
  for (const k of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, k).mockImplementation(() => {})
  process.on('unhandledRejection', () => {})
  const found: any[] = [], notRun: string[] = []; let calls = 0, reached = 0
  for (const f of files) {
    const src = readFileSync(f, 'utf8'); let mod: any
    try { mod = await import(path.resolve(f)) } catch (e) { notRun.push(f + ': ' + String((e as Error).message).slice(0, 120)); continue }
    const route = f.slice(API.length + 1, -'/route.ts'.length), params: any = {}
    for (const m of route.matchAll(/\[(\.\.\.)?(\w+)\]/g)) params[m[2]] = m[1] ? [SHOP_B, ROW_B] : /slug/i.test(m[2]) ? 'shop-b' : /business|^bid$/i.test(m[2]) ? SHOP_B : /action|type/.test(m[2]) ? (src.match(new RegExp(`['"](\\w+)['"]\\s*:`))?.[1] ?? 'x') : ROW_B
    const keys = new Set(['business_id', 'businessId', 'bid', 'id', 'slug']); for (const m of src.matchAll(/(?:\.get\(|has\()\s*['"](\w+)['"]/g)) keys.add(m[1]); for (const m of src.matchAll(/\b(?:body|b|data|params|sp|q)\??\.(\w+)/g)) keys.add(m[1]); for (const m of src.matchAll(/(?:const|let)\s*\{([^}=]+)\}\s*=\s*(?:await\s+)?(?:req|request|body|parsed)/g)) for (const k of m[1].split(',')) { const n = k.split(/[:=]/)[0].trim(); if (/^\w+$/.test(n)) keys.add(n) }
    const filled = Object.fromEntries([...keys].map(k => [k, asked(k)]))
    const url = 'https://x.test/api/' + route.replace(/\[(\.\.\.)?(\w+)\]/g, (_, _d, n) => [params[n]].flat().join('/')) + '?' + new URLSearchParams(Object.entries(filled).filter(([, v]) => typeof v !== 'object').map(([k, v]) => [k, String(v)]))
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      if (typeof mod[method] !== 'function') continue
      const ask = async (who: string | null) => {
        await new Promise(d => setTimeout(d, 25)); now.who = who; touched.length = 0; calls++
        const { NextRequest } = await import('next/server')
        const req = new NextRequest(url, { method, headers: { 'content-type': 'application/json', origin: 'https://x.test', host: 'x.test' }, ...(method === 'GET' ? {} : { body: JSON.stringify(filled) }) })
        let status = 0, text = ''
        try { const r = await Promise.race([Promise.resolve(mod[method](req, { params: Object.assign(Promise.resolve(params), params) })), new Promise<null>(d => setTimeout(() => d(null), 5000))]) as Response | null; if (r) { status = r.status; text = await Promise.race([r.text(), new Promise<string>(d => setTimeout(() => d(''), 3000))]) } } catch { status = -1 }
        return { status, leaks: text.includes(SECRET_B), touched: [...touched], text }
      }
      for (const [name, who] of [['ownerA', OWNER_A], ['removed', GONE], ['cashier', CASHIER], ['nobody', null], ['manager', MANAGER]] as const) {
        const r = await ask(who); if (!r.leaks && !r.touched.length) continue
        found.push({ route, method, as: name, status: r.status, leaks: r.leaks, touched: r.touched.slice(0, 4), at: r.leaks ? r.text.slice(Math.max(0, r.text.indexOf(SECRET_B) - 60), r.text.indexOf(SECRET_B) + 60) : undefined, ok: OK[`${method} ${route}`] })
      }
      // Last, so that anything it still writes in the background cannot be taken for one of the others.
      const control = await ask(OWNER_B); const hit = control.leaks || control.touched.length > 0; if (hit) reached++
    }
  }
  writeFileSync(process.env.OUT ?? '/tmp/shop-wall.json', JSON.stringify({ files: files.length, calls, reached, notRun, found }, null, 1))
  expect(found.filter(x => !x.ok).map(x => `${x.method} ${x.route} as ${x.as}`)).toEqual([])
})
