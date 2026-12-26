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
const cache = (m: Map<string, Response>) => ({ put: async (k: string | Request, r: Response) => { m.set(url(k), r) }, match: async (k: string | Request) => m.get(url(k))?.clone(), delete: async (k: string | Request) => m.delete(url(k)), keys: async () => [...m.keys()].map(u => new Request(u)) })
beforeEach(() => {
  on = {}; stores = new Map()
  const caches = { open: async (n: string) => { if (!stores.has(n)) stores.set(n, new Map()); return cache(stores.get(n)!) }, keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n) }
  vm.runInNewContext(CODE, { self: { location: { origin: O }, addEventListener: (t: string, f: (e: unknown) => void) => { on[t] = f }, skipWaiting() {}, clients: {}, registration: {} }, caches, fetch: async (r: Request) => server(new URL(r.url).pathname), Response, Headers, Request, URL, Date, console, indexedDB: {} })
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
  it('the wall tablet’s list is not touched by that', async () => { as('sam'); await get('/api/staff/portal/kiosk'); await get(HOME); server = () => new Response('{}', { status: 401 }); await get(HOME); gone(); expect((await get('/api/staff/portal/kiosk')).headers.get('X-Aria-Kept')).toBe('1') })
})
