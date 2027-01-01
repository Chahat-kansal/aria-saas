/**
 * TEAM-8 — the very first Home page has the person's next shift in it. It must be theirs, never kept, and nothing at all for a login that is off.
 * MUTATIONS (each red, list in reports/team8/look.md): the switched-off check skipped; the signed-out-everywhere check skipped; the read not tied to the login's own id; a failed read thrown
 * at the page; no limit on the wait; a login near its end read anyway; the page made once for everybody; every request sent to it; the worker keeping it; the phone asking again at once;
 * a press before the code lost; the wrong language shown first.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { build, type Plugin } from 'esbuild'
import { JSDOM } from 'jsdom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const S = vi.hoisted(() => ({ user: null as { id: string } | null, people: [] as Array<Record<string, unknown>>, token: '', asked: [] as unknown[], home: null as null | ((id: { staff_member_id: string }) => Promise<unknown>) }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({
  auth: { getUser: async () => ({ data: { user: S.user } }), getSession: async () => ({ data: { session: { access_token: S.token } }, error: null }) },
  from: () => { const want: Array<[string, unknown]> = [], q = { select: () => q, eq: (k: string, v: unknown) => { want.push([k, v]); return q }, maybeSingle: async () => { const got = S.people.filter(p => want.every(([k, v]) => p[k] === v)); return got.length > 1 ? { data: null, error: { code: 'PGRST116', message: 'more than one row' } } : { data: got[0] ?? null, error: null } } }; return q },
}) }))
vi.mock('./portal-home', () => ({ loadHome: async (id: { staff_member_id: string }) => { S.asked.push(id); return S.home ? S.home(id) : { me: { id: id.staff_member_id } } } }))
import { canRead, firstAnswer } from './first-answer'
import { FIRST_MARK, FIRST_PATH, HOME_PATH, PLAIN, SEND_PATH, seenPath, WORKER_COOKIE } from './first-path'

const SRC = path.resolve(__dirname, '../..'), read = (f: string) => readFileSync(path.resolve(SRC, f), 'utf8')
const jwt = (o: object) => ['e30', Buffer.from(JSON.stringify(o)).toString('base64url'), 'x'].join('.'), cookie = (secs: number, name = 'sb-abc-auth-token') => [{ name, value: 'base64-' + Buffer.from(JSON.stringify({ expires_at: Math.floor(Date.now() / 1000) + secs })).toString('base64url') }]
const person = (id: string, user_id: string, o = {}) => ({ id, user_id, status: 'active', business_id: 'b', first_name: id, last_name: 'X', portal_enabled: true, custom_fields: {}, ...o })
beforeEach(() => { S.user = { id: 'u1' }; S.people = [person('sam', 'u1'), person('mia', 'u2')]; S.asked = []; S.home = null; S.token = jwt({ iat: Math.floor(Date.now() / 1000), amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) }] }); vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

describe('whose answer is in the page', () => {
  it('the signed-in person’s own, and no other', async () => { expect(await firstAnswer(cookie(3600))).toEqual({ me: { id: 'sam' } }); S.user = { id: 'u2' }; expect(await firstAnswer(cookie(3600))).toEqual({ me: { id: 'mia' } }); expect(S.asked).toHaveLength(2) })
  it('nothing for a login that is switched off, gone, unknown, or signed out everywhere, and Home is not even read', async () => {
    for (const o of [{ portal_enabled: false }, { status: 'terminated' }, { user_id: 'somebody-else' }]) { S.people = [person('sam', 'u1', o)]; expect(await firstAnswer(cookie(3600)), JSON.stringify(o)).toBeNull() }
    S.user = null; expect(await firstAnswer(cookie(3600))).toBeNull(); S.user = { id: 'u1' }
    S.people = [person('sam', 'u1', { custom_fields: { access: { out_at: new Date(Date.now() + 60_000).toISOString() } } })]; expect(await firstAnswer(cookie(3600))).toBeNull(); expect(S.asked).toEqual([])
  })
  it('an owner who is not on the team gets the plain page; one who is gets their own; a person with two jobs gets the plain page, never the wrong shop', async () => {
    S.user = { id: 'owner' }; expect(await firstAnswer(cookie(3600))).toBeNull(); expect(S.asked).toEqual([]); S.people.push(person('olga', 'owner')); expect(await firstAnswer(cookie(3600))).toEqual({ me: { id: 'olga' } })
    S.asked = []; S.user = { id: 'u1' }; S.people.push(person('sam-2', 'u1', { business_id: 'other' })); expect(await firstAnswer(cookie(3600))).toBeNull(); expect(S.asked).toEqual([])
  })
  it('no login, or one that would have to be renewed, is left to the page’s own code: a page cannot store a renewed login', async () => {
    expect(await firstAnswer([])).toBeNull(); expect(await firstAnswer(cookie(-10))).toBeNull(); expect(await firstAnswer(cookie(60))).toBeNull(); expect(canRead([{ name: 'sb-abc-auth-token', value: 'base64-rubbish' }])).toBe(false); expect(canRead(cookie(3600, 'other'))).toBe(false); expect(S.asked).toEqual([])
    const v = cookie(3600)[0].value; expect(canRead([{ name: 'sb-abc-auth-token.1', value: v.slice(20) }, { name: 'sb-abc-auth-token.0', value: v.slice(0, 20) }])).toBe(true)
  })
  it('a failed or a slow read puts nothing in the page and does not break it', async () => { S.home = async () => { throw new Error('database down') }; expect(await firstAnswer(cookie(3600))).toBeNull(); S.home = () => new Promise(() => {}); const at = Date.now(); expect(await firstAnswer(cookie(3600), 60)).toBeNull(); expect(Date.now() - at).toBeLessThan(2000) })
})

describe('where it is sent and kept', () => {
  it('the same identity check and the same function as the Home address, and made anew for every request', () => {
    const own = read('lib/staff/first-answer.ts'), api = read('app/api/staff/portal/home/route.ts'); for (const w of ["resolvePortalIdentity", "loadHome(me)"]) { expect(own).toContain(w); expect(api).toContain(w) }
    for (const f of ['page.tsx', 'layout.tsx']) { const s = read('app/staff-first-answer/' + f); expect(s, f).toContain("export const dynamic = 'force-dynamic'"); expect(s, f).not.toMatch(/revalidate|unstable_cache|generateStaticParams|force-static|force-cache/) }; expect(own).not.toMatch(/unstable_cache|cache\(/)
  })
  it('it is handed over saying that no worker may keep it, with the person’s own login and nothing else of theirs; if it cannot be had, the plain page, once', async () => {
    const { GET } = await import('@/app/staff-first-answer/send/route'), { NextRequest } = await import('next/server'), asked: Array<[string, Headers]> = []; vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const ask = async (answer: () => Response | Promise<Response>) => { vi.stubGlobal('fetch', async (u: string, i: RequestInit) => { asked.push([u, new Headers(i.headers)]); expect(i.cache).toBe('no-store'); return answer() }); try { return await GET(new NextRequest('http://t' + SEND_PATH + '?from=x', { headers: { cookie: 'a=1', 'accept-language': 'hi', 'x-other': 'no' } })) } finally { vi.unstubAllGlobals() } }
    const html = { 'content-type': 'text/html; charset=utf-8', link: '</font.woff2>; rel=preload', vary: 'RSC' }, ok = await ask(() => new Response('Sam 8 am', { headers: html }))
    expect([ok.status, await ok.text(), ok.headers.get('vary'), ok.headers.get('link')]).toEqual([200, 'Sam 8 am', '*', null]); expect(ok.headers.get('cache-control')).toMatch(/private.*no-store/)
    expect([asked[0][0], asked[0][1].get('cookie'), asked[0][1].get('x-other')]).toEqual(['http://t' + FIRST_PATH + '?from=x', 'a=1', null])
    for (const bad of [() => new Response('x', { status: 500, headers: html }), () => new Response(null, { status: 307, headers: { location: '/login' } }), () => new Response('{}', { headers: { 'content-type': 'application/json' } }), () => { throw new TypeError('no way through') }]) { const r = await ask(bad); expect([r.status, r.headers.get('location'), r.headers.get('vary')]).toEqual([307, `${HOME_PATH}?from=x&${PLAIN}=1`, '*']) }
  })
  it('only a browser opening Home, on a phone without the app’s worker, is answered with it', async () => {
    const conf = await ((await import(/* @vite-ignore */ path.resolve(SRC, '../next.config.mjs'))).default as (phase: string, ctx: object) => Promise<{ rewrites: () => Promise<{ beforeFiles: unknown[] } & Record<string, unknown>> }>)('phase-production-server', {})
    expect(await conf.rewrites()).toEqual({ beforeFiles: [{ source: HOME_PATH, destination: SEND_PATH, has: [{ type: 'header', key: 'sec-fetch-dest', value: 'document' }], missing: [{ type: 'cookie', key: WORKER_COOKIE }, { type: 'query', key: PLAIN }] }] })
    expect([FIRST_PATH, '/staff/portal/schedule', null].map(seenPath)).toEqual([HOME_PATH, '/staff/portal/schedule', '']); expect(read('app/staff/portal/page.tsx')).not.toMatch(/firstAnswer|cookies|headers/)
  })
})

// ── The page itself: drawn by the server, then taken over by the phone ──
const req = createRequire(path.resolve('package.json')), React = req('react') as typeof import('react')
const client: Plugin = { name: 'login', setup(b) { b.onResolve({ filter: /^@\/lib\/supabase$/ }, () => ({ path: 'sb', namespace: 'x' })); b.onLoad({ filter: /.*/, namespace: 'x' }, () => ({ contents: 'export const supabase = { auth: { getSession: async () => ({ data: { session: {} } }), signOut: async () => ({}) } }' })) } }
const shift = { week_start: '2026-12-28', shift_id: 's', start_time: '2026-12-28T08:00:00', end_time: '2026-12-28T16:06:00', hours: 7.6, tasks: [], can_answer: true, area_name: 'Deli', role: null, break_minutes: 30 }
const homeOf = (now: string) => ({ me: { id: 'sam', first: 'Sam', last: 'X', position: '', color: '#000', employment_type: 'full_time' }, timezone: 'Australia/Melbourne', today: '2026-12-26', now, clock: { state: 'out', since: null, break_since: null, break_minutes: 0 }, shifts: [shift], next: { case: 'later', title: 'You work next week', words: 'Nothing for you this week. Your first shift next week:', shift_id: 's' }, with: { s: ['Mia'] }, open: [], on_call: false, asks: [], open_asks: [], changed: [], weeks: [{ from: '2026-12-21', to: '2026-12-27', hours: 38, pay_cents: 174242, shifts: 5, waiting: 0 }, { from: '2026-12-14', to: '2026-12-20', hours: 38, pay_cents: 138000, shifts: 5, waiting: 0 }], balances: [], leave_waiting: 0, papers: [], handover: [], notices: [], unread: 2, alerts_new: 1 })
let made: Promise<string> | null = null
const code = () => (made ??= build({ stdin: { contents: `export { default as Shell } from '@/app/staff/StaffShell'; export { Home } from '@/components/staff-app/Home'; export { firstScript } from '@/lib/staff/portal-words-load'`, resolveDir: SRC, loader: 'tsx' }, bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', 'next', 'next/*'], alias: { '@': SRC }, plugins: [client], logLevel: 'silent' }).then(o => o.outputFiles[0].text))
async function load(pathname: string) {
  const Link = ({ href, children, ...p }: { href: string; children: unknown }) => React.createElement('a', { href, ...p }, children as never), mod = { exports: {} as Record<string, never> }
  new Function('require', 'module', 'exports', await code())((id: string) => (id === 'next/navigation' ? { usePathname: () => pathname, useRouter: () => ({ push() {}, replace() {} }) } : id === 'next/link' ? { __esModule: true, default: Link } : req(id)), mod, mod.exports); return mod.exports as unknown as { Shell: never; Home: never; firstScript: (l: string) => string }
}
async function first(lang: string, stored: string | null, o: { early?: (w: Window) => void; words?: 'fail' } = {}) {
  const words = (l: string) => JSON.parse(readFileSync(`public/staff-words/${l}.json`, 'utf8')) as Record<string, string>, d = homeOf(new Date().toISOString()), props = { first: { lang, words: lang === 'en' ? null : words(lang), show: true } }
  const srv = await load(FIRST_PATH), tree = (m: typeof srv) => React.createElement(m.Shell, props as never, React.createElement(m.Home, { first: d } as never))
  const html = (req('react-dom/server') as typeof import('react-dom/server')).renderToString(tree(srv))
  const dom = new JSDOM(`<!doctype html><html lang="en"><head></head><body><div id="a">${html}</div></body></html>`, { url: 'http://localhost' + HOME_PATH, pretendToBeVisual: true }), w = dom.window, asked: string[] = [], wrong: string[] = []
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'HTMLElement', 'Node', 'CustomEvent', 'Event'] as const) vi.stubGlobal(k, k === 'window' ? w : (w as unknown as Record<string, unknown>)[k])
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'x', maxTouchPoints: 0 }); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); if (stored) w.localStorage.setItem('aria-staff-lang', stored)
  vi.stubGlobal('fetch', async (url: string, i: { method?: string } = {}) => { asked.push((i.method ?? 'GET') + ' ' + url); const l = /staff-words\/(\w+)\.json/.exec(url)?.[1]; return l ? new Response(JSON.stringify(words(l))) : new Response(url.endsWith('/home') ? JSON.stringify({ ...d, me: { ...d.me, first: 'Again' } }) : url.includes('/portal/') && !/count=1|session|clock/.test(url) ? 'null' : '{}', { status: /papers/.test(url) ? 401 : 200 }) })
  let jar = ''; Object.defineProperty(w.document, 'cookie', { set: (v: string) => { jar += v + '\n' }, get: () => '' })
  new Function('document', 'window', 'localStorage', srv.firstScript(lang))(w.document, w, w.localStorage); const held = w.document.documentElement.hasAttribute('data-staff-wait'); o.early?.(w as unknown as Window)
  const box = w.document.getElementById('a')!, before = box.innerHTML, m = await load(HOME_PATH), { hydrateRoot } = req('react-dom/client') as typeof import('react-dom/client'), { act } = req('react-dom/test-utils') as { act: (f: () => Promise<void> | void) => Promise<void> }
  vi.mocked(console.error).mockImplementation((...a: unknown[]) => { wrong.push(String(a[0]).slice(0, 200)) }); let root!: { unmount: () => void }
  await act(async () => { root = hydrateRoot(box, tree(m), { onRecoverableError: e => { wrong.push(String(e)) } }) }); await act(async () => { await new Promise(r => setTimeout(r, 80)) }); close = () => root.unmount()
  return { html, before, box, asked, told: () => /aria-staff-lang=(\w+)/.exec(jar)?.[1], wrong: wrong.filter(x => !/useLayoutEffect/.test(x)), held, w, doc: w.document }
}
let close: () => void = () => {}
afterEach(() => { close(); close = () => {}; vi.unstubAllGlobals() })
describe('the page', () => {
  it('has the greeting, the shift and the clock before any code runs; the code takes over the same page and does not ask again', async () => {
    const p = await first('en', null); for (const x of ['data-testid="next-shift"', '8 am to 4:06 pm', 'Sam', 'data-action="in"', 'staff-tabs']) expect(p.html).toContain(x); expect(p.html).not.toContain('animate-spin')
    expect(p.wrong).toEqual([]); expect(p.held).toBe(false); expect(p.asked.some(a => a.endsWith('/portal/home'))).toBe(false); expect(p.box.textContent).toContain('8 am to 4:06 pm'); expect(p.box.textContent).not.toContain('Again'); expect(p.doc.querySelector('[data-testid="unread-count"]')?.getAttribute('data-count')).toBe('3')
  }, 60_000)
  it.each(['hi', 'ar', 'ne'])('in %s from the first word, menu and all, with nothing fetched for it', async l => {
    const p = await first(l, l), say = (JSON.parse(readFileSync(`public/staff-words/${l}.json`, 'utf8')) as Record<string, string>)['Shifts']; expect(p.html).toContain(say); expect(p.html).not.toMatch(/>(Home|Shifts|Clock in|You work next week)</); expect(p.wrong).toEqual([]); expect(p.held).toBe(false); expect(p.asked.filter(a => a.includes('staff-words'))).toEqual([]); expect([p.doc.documentElement.lang, p.doc.documentElement.dir]).toEqual([l, l === 'ar' ? 'rtl' : 'ltr'])
  }, 60_000)
  it('a phone that had not told the server its language is held back, then drawn in it, and has told it now', async () => { const p = await first('en', 'hi'); expect(p.held).toBe(true); expect(p.doc.documentElement.hasAttribute('data-staff-wait')).toBe(false); expect(p.box.textContent).toMatch(/[\u0900-\u097f]{3}/); expect(p.told()).toBe('hi') }, 60_000)
  it('a button pressed before the code is there is pressed once, when it is', async () => {
    const press = (w: Window) => { const b = w.document.querySelector<HTMLElement>('[data-testid="clock-button"][data-action="in"]')!; b.click(); b.click() }; const p = await first('en', null, { early: press }); await new Promise(r => setTimeout(r, 50))
    expect(p.asked.filter(a => a === 'POST /api/staff/portal/clock')).toHaveLength(1); expect(p.doc.querySelector<HTMLElement>('[data-action="in"]')?.style.opacity ?? '').not.toBe('.6')
  }, 60_000)
  it('leaves the sign-in client out of what comes first; the ordinary pages, which the worker keeps, bring it', () => { for (const f of ['layout.tsx', 'page.tsx']) expect(read('app/staff-first-answer/' + f).replace(/^\s*\/\/.*$/gm, '')).not.toMatch(/staff\/layout|WithLogin|lib\/supabase'/); expect(read('app/staff/layout.tsx')).toContain('<WithLogin />'); for (const f of ['app/staff/StaffShell.tsx', 'components/staff-app/StillIn.tsx', 'components/staff-app/Home.tsx']) expect(read(f)).not.toMatch(/from '@\/lib\/supabase'/) })
  it('its mark is on it, for the worker', () => { expect(read('app/staff-first-answer/layout.tsx')).toContain('[FIRST_MARK]'); expect(readFileSync('public/staff-sw.js', 'utf8')).toContain(FIRST_MARK) })
})
