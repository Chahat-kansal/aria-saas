import { readFileSync } from 'fs'
import path from 'path'
import vm from 'vm'
import { beforeEach, describe, expect, it } from 'vitest'
/**
 * TEAM-8 — what the staff app's worker (public/staff-sw.js) keeps for opening with no signal: the signed-in person's own Home and Shifts, with the
 * time they were saved, and nobody else's. The real file is run here against a pretend cache and server.
 */
const CODE = readFileSync(path.resolve(__dirname, '../../../public/staff-sw.js'), 'utf8'), O = 'http://t'
let on: Record<string, (e: unknown) => void>, stores: Map<string, Map<string, Response>>, server: (path: string) => Response
const url = (k: string | Request) => new URL(typeof k === 'string' ? k : k.url, O).href
const cache = (m: Map<string, Response>) => ({ put: async (k: string | Request, r: Response) => { if ((r.headers.get('vary') ?? '').split(',').some(v => v.trim() === '*')) throw new TypeError('Vary header contains *'); m.set(url(k), r) }, match: async (k: string | Request) => m.get(url(k))?.clone(), delete: async (k: string | Request) => m.delete(url(k)), keys: async () => [...m.keys()].map(u => new Request(u)) })
beforeEach(() => {
  on = {}; stores = new Map()
  const caches = { open: async (n: string) => { if (!stores.has(n)) stores.set(n, new Map()); return cache(stores.get(n)!) }, keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n) }
  vm.runInNewContext(CODE, { self: { location: { origin: O }, addEventListener: (t: string, f: (e: unknown) => void) => { on[t] = f }, skipWaiting() {}, clients: {}, registration: {} }, caches, fetch: async (r: Request | string) => server(new URL(typeof r === 'string' ? r : r.url, O).pathname), Response, Headers, Request, URL, Date, console, indexedDB: {} })
})
const HOME = '/api/staff/portal/home', SHIFTS = '/api/staff/portal/schedule?view=roster'
const get = async (p: string) => { let a: Promise<Response> | null = null; on.fetch({ request: new Request(O + p), respondWith: (r: Promise<Response>) => { a = r } }); const r = await a!; await new Promise(f => setTimeout(f, 5)); return r }
const as = (who: string) => { server = p => new Response(JSON.stringify({ who, p }), { status: 200, headers: { 'X-Aria-For': who } }) }
const gone = () => { server = () => { throw new TypeError('Failed to fetch') } }

describe('the staff app with no signal', () => {
  it('Shifts comes back marked as kept, with the time it was saved; each view apart', async () => {
    as('sam'); const before = Date.now(); expect((await get(SHIFTS)).headers.get('X-Aria-Kept')).toBeNull(); await get(HOME); gone()
    const r = await get(SHIFTS); expect(r.headers.get('X-Aria-Kept')).toBe('1'); const at = Date.parse(r.headers.get('X-Aria-Saved-At')!); expect(at).toBeGreaterThanOrEqual(before); expect(at).toBeLessThanOrEqual(Date.now()); expect(await r.json()).toMatchObject({ who: 'sam' })
    expect((await get(HOME)).headers.get('X-Aria-Kept')).toBe('1'); await expect(get('/api/staff/portal/schedule')).rejects.toThrow()
  })
  it('someone else signing in on this phone never sees the shifts of the person before', async () => { as('sam'); await get(SHIFTS); await get(HOME); as('mia'); await get(HOME); gone(); expect(await (await get(HOME)).json()).toMatchObject({ who: 'mia' }); await expect(get(SHIFTS)).rejects.toThrow() })
  it('access switched off or signed out: one refusal drops both; a server fault drops nothing', async () => {
    as('sam'); await get(SHIFTS); await get(HOME); server = () => new Response('{}', { status: 500 }); await get(HOME); gone(); expect((await get(SHIFTS)).status).toBe(200)
    server = () => new Response('{}', { status: 401 }); await get(HOME); gone(); await expect(get(SHIFTS)).rejects.toThrow(); await expect(get(HOME)).rejects.toThrow()
  })
  it('one open is enough: with neither page nor answer loaded through the worker, Home and Shifts are made ready, with their code', async () => {
    const asked: string[] = [], made = async () => { const w: Promise<unknown>[] = []; on.message({ data: { type: 'staff-ready' }, waitUntil: (p: Promise<unknown>) => w.push(p) }); await Promise.all(w) }
    server = p => { asked.push(p); return p.startsWith('/staff') ? new Response(`<script src="/_next/static/chunks/app${p}/page-1.js?dpl=9"></script><link href="/_next/static/css/a.css"/><script>["static/chunks/7-x.js"]</script>`, { status: 200 }) : p.startsWith('/_next') ? new Response('code') : new Response(JSON.stringify({ p }), { status: 200, headers: { 'X-Aria-For': 'sam' } }) }
    await made(); const first = asked.length; await made(); expect(asked).toHaveLength(first)   // not again for ten minutes
    gone(); for (const p of [SHIFTS, HOME]) expect((await get(p)).headers.get('X-Aria-Kept')).toBe('1')
    for (const p of ['/staff/portal', '/staff/portal/schedule']) { let a: Promise<Response> | null = null; on.fetch({ request: { method: 'GET', url: O + p, mode: 'navigate', headers: new Headers() }, respondWith: (r: Promise<Response>) => { a = r } }); expect(await (await a!).text()).toContain('page-1.js') }
    for (const p of ['/_next/static/chunks/app/staff/portal/schedule/page-1.js', '/_next/static/css/a.css', '/_next/static/chunks/7-x.js']) expect(await (await get(p)).text()).toBe('code')
  })
  it('the chosen language is kept with the page that needs it, old words and other languages make way, and with no signal an older copy still serves', async () => {
    const ready = async (lang?: string) => { const w: Promise<unknown>[] = []; on.message({ data: { type: 'staff-ready', lang }, waitUntil: (p: Promise<unknown>) => w.push(p) }); await Promise.all(w) }, kept = () => [...(stores.get('staff-v1-code')?.keys() ?? [])].filter(k => k.includes('staff-words'))
    server = p => (p.startsWith('/staff-words/') ? new Response('words ' + p) : p.startsWith('/staff') ? new Response(`<script>f={"zh":"/staff-words/zh.json?v=1a","hi":"/staff-words/hi.json?v=2b"}</script>`) : new Response('{}', { headers: { 'X-Aria-For': 'sam' } }))
    await ready('en'); expect(kept()).toEqual([]); await get('/staff-words/hi.json?v=0a'); await get('/staff-words/zh.json?v=1a'); await ready('hi'); expect(kept()).toEqual([O + '/staff-words/hi.json?v=2b'])
    gone(); expect(await (await get('/staff-words/hi.json?v=2b')).text()).toBe('words /staff-words/hi.json'); expect(await (await get('/staff-words/hi.json?v=3c')).text()).toBe('words /staff-words/hi.json'); await expect(get('/staff-words/ne.json?v=1a')).rejects.toThrow()
  })
  it('a phone that still has the worker of 26 Dec 2026: it would keep that page, so it is never handed one', async () => {
    // The old worker itself, word for word. What a worker carries no longer says "document" (measured in Chromium, Firefox and WebKit through this same file; reports/team8/look.md).
    const conf = await ((await import(/* @vite-ignore */ path.resolve(__dirname, '../../../next.config.mjs'))).default as (phase: string, ctx: object) => Promise<{ rewrites: () => Promise<{ beforeFiles: Array<{ has: Array<{ key: string; value?: string }>; missing: Array<{ key: string }> }> }> }>)('phase-production-server', {}), rule = (await conf.rewrites()).beforeFiles[0]
    const answer = (h: Record<string, string>, cookies: string[]) => new Response(rule.has.every(x => x.key in h && (!x.value || h[x.key] === x.value)) && !rule.missing.some(x => cookies.includes(x.key)) ? '<script data-first-answer="">x</script>Sam 8 am' : 'plain', { headers: star && h['sec-fetch-dest'] === 'document' ? { Vary: 'RSC, *' } : { Vary: 'RSC' } })
    const old = readFileSync(path.resolve(__dirname, 'fixtures/staff-sw-26-dec-2026.js.txt'), 'utf8'), was: typeof on = {}, kept = new Map<string, Map<string, Response>>(); let carried: Record<string, string> = {}, up = true, star = false
    vm.runInNewContext(old, { self: { location: { origin: O }, addEventListener: (t: string, f: (e: unknown) => void) => { was[t] = f }, skipWaiting() {}, clients: {}, registration: {} }, caches: { open: async (n: string) => { if (!kept.has(n)) kept.set(n, new Map()); return cache(kept.get(n)!) }, keys: async () => [...kept.keys()], delete: async (n: string) => kept.delete(n) }, fetch: async () => { if (!up) throw new TypeError('no signal'); return answer(carried, []) }, URL, Response, Request, Headers, Date, Promise, Set, JSON, setTimeout, console })
    const open = async () => { let a: Promise<Response> | null = null; was.fetch({ request: { method: 'GET', url: O + '/staff/portal', mode: 'navigate', headers: new Headers() }, respondWith: (r: Promise<Response>) => { a = r } }); const t = await (await a!).text(); await new Promise(f => setTimeout(f, 5)); return t }
    carried = { 'sec-fetch-dest': 'document' }; expect(await open()).toContain('Sam'); up = false; expect(await open(), 'the old worker does keep what it is given').toContain('Sam')
    // The second barrier on its own: handed that page with the header it really has, the old worker shows it and cannot keep it.
    kept.clear(); up = true; star = true; expect(await open()).toContain('Sam'); expect([...(kept.get('staff-v1-pages')?.keys() ?? [])]).toEqual([]); up = false; await expect(open()).rejects.toThrow('no signal')
    up = true; for (const c of [{ 'sec-fetch-dest': 'empty', 'sec-ch-ua': '"Chromium"' }, { 'sec-fetch-dest': 'empty' }, {}] as Array<Record<string, string>>) { carried = c; up = true; expect(await open(), JSON.stringify(c)).toBe('plain'); up = false; expect(await open()).toBe('plain') }
  })
  it('the very first Home page, with one person’s shifts in it, is never kept, whichever way it came; the plain page is', async () => {
    const pages = () => [...(stores.get('staff-v1-pages')?.keys() ?? [])], open = async () => { let a: Promise<Response> | null = null; on.fetch({ request: { method: 'GET', url: O + '/staff/portal', mode: 'navigate', headers: new Headers() }, respondWith: (r: Promise<Response>) => { a = r } }); const t = await (await a!).text(); await new Promise(f => setTimeout(f, 5)); return t }
    const made = async () => { const w: Promise<unknown>[] = []; on.message({ data: { type: 'staff-ready' }, waitUntil: (p: Promise<unknown>) => w.push(p) }); await Promise.all(w) }
    server = p => (p.startsWith('/staff') ? new Response('<script data-first-answer="">x</script>Sam 8 am') : new Response('{}', { headers: { 'X-Aria-For': 'sam' } })); expect(await open()).toContain('Sam'); await made(); expect(pages()).toEqual([])
    server = p => (p.startsWith('/staff') ? new Response('plain') : new Response('{}', { headers: { 'X-Aria-For': 'sam' } })); expect(await open()).toBe('plain'); expect(pages()).toEqual([O + '/staff/portal']); gone(); expect(await open()).toBe('plain')
  })
  it('nobody signed in: nothing is kept', async () => { server = () => new Response('{}', { status: 401 }); const w: Promise<unknown>[] = []; on.message({ data: { type: 'staff-ready' }, waitUntil: (p: Promise<unknown>) => w.push(p) }); await Promise.all(w); gone(); await expect(get(HOME)).rejects.toThrow(); expect(stores.get('staff-v1-pages')?.size ?? 0).toBe(0) })
  it('the wall tablet’s list is not touched by that', async () => { as('sam'); await get('/api/staff/portal/kiosk'); await get(HOME); server = () => new Response('{}', { status: 401 }); await get(HOME); gone(); expect((await get('/api/staff/portal/kiosk')).headers.get('X-Aria-Kept')).toBe('1') })
})
