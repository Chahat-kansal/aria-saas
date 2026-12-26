/**
 * Test helper (not shipped: nothing in the app imports it). Draws real screens inside the real BusinessProvider and
 * QueryProvider, in jsdom, against a pretend server that keeps what is saved. So a test can press Save on one screen
 * and look at another. Compiled with esbuild, as staff-app.test.ts and needs-you.test.ts do.
 */
import { build } from 'esbuild'
import { createRequire } from 'module'
import { JSDOM, VirtualConsole } from 'jsdom'
import path from 'path'
import { vi } from 'vitest'

const SRC = path.resolve(__dirname, '../..')
export const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222'

export interface Call { method: string; url: string; body: unknown }
export type Answer = { status?: number; body?: unknown } | Promise<{ status?: number; body?: unknown }> | 'dropped'

/** Dates as Chrome writes them: it carries no Nepali and falls back to English without a word. Node does carry it, so without this a test cannot see it. Put back by the returned function. */
export function chromeDates(): () => void {
  const p = Date.prototype, was = { d: p.toLocaleDateString, t: p.toLocaleTimeString }, l = (x: unknown) => (String(x).startsWith('ne') ? 'en-US' : x) as string
  p.toLocaleDateString = function (this: Date, x?: unknown, o?: unknown) { return was.d.call(this, l(x ?? 'en-AU'), o as Intl.DateTimeFormatOptions) } as typeof p.toLocaleDateString
  p.toLocaleTimeString = function (this: Date, x?: unknown, o?: unknown) { return was.t.call(this, l(x ?? 'en-AU'), o as Intl.DateTimeFormatOptions) } as typeof p.toLocaleTimeString
  return () => { p.toLocaleDateString = was.d; p.toLocaleTimeString = was.t }
}

/** The signed-in person and their businesses, in place of the Supabase browser client. */
const SUPABASE = `
const t = globalThis.__kit
const chain = rows => { const c = { select: () => c, eq: () => c, or: () => c, order: () => Promise.resolve({ data: rows, error: null }), maybeSingle: () => Promise.resolve({ data: { business_id: t.active }, error: null }), single: () => Promise.resolve({ data: { ...rows.find(r => r.id === t.active) }, error: null }), upsert: r => { t.active = r.business_id; return Promise.resolve({ error: null }) } }; return c }
const channel = { on: () => channel, subscribe: () => channel }
export const supabase = {
  auth: { getUser: async () => ({ data: { user: t.user }, error: t.noUser ?? null }), getSession: async () => ({ data: { session: t.user ? { user: t.user } : null } }), onAuthStateChange: fn => { t.auth.add(fn); return { data: { subscription: { unsubscribe: () => t.auth.delete(fn) } } } }, signOut: async o => { t.out.push(o?.scope ?? 'this login'); return { error: null } } },
  from: () => chain(t.businesses), channel: () => channel, removeChannel: () => {},
}
export const supabaseAdmin = null`

const NEXT_NAV = `export const usePathname = () => globalThis.__kit.path; export const useRouter = () => ({ push: u => globalThis.__kit.went.push(u), replace() {}, refresh() {}, back() {}, prefetch() {} }); export const useSearchParams = () => new URLSearchParams(''); export const useParams = () => ({}); export const redirect = () => {}; export const notFound = () => {}`
const NEXT_LINK = `import { createElement } from 'react'; export default function Link({ href, children, prefetch, scroll, ...r }) { return createElement('a', { href: String(href), ...r }, children) }`

export async function screens(imports: string, answer: (c: Call) => Answer) {
  // jsdom cannot leave a page; it says so, and that is how a test sees the attempt.
  const left: string[] = [], out0 = new VirtualConsole(); out0.on('jsdomError', e => { if (/navigation/i.test(e.message)) left.push(e.message) })
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { virtualConsole: out0, url: 'http://localhost/dashboard', pretendToBeVisual: true }), w = dom.window
  const calls: Call[] = [], kit = { user: { id: 'owner-1' } as { id: string } | null, active: A, businesses: [{ id: A, name: 'Sip', timezone: 'Australia/Melbourne', industry: 'cafe' }, { id: B, name: 'Second', timezone: 'Australia/Melbourne', industry: 'cafe' }], auth: new Set<(e: string, s: unknown) => void>(), path: '/dashboard', went: [] as string[], out: [] as string[], noUser: null as { name: string } | null }
  for (const [k, v] of Object.entries({ __kit: kit, window: w, self: w, document: w.document, navigator: w.navigator, localStorage: w.localStorage, sessionStorage: w.sessionStorage, CustomEvent: w.CustomEvent, Event: w.Event, HTMLElement: w.HTMLElement, Node: w.Node, Element: w.Element, getComputedStyle: w.getComputedStyle, MutationObserver: w.MutationObserver, requestAnimationFrame: (f: () => void) => setTimeout(f, 0), cancelAnimationFrame: (n: number) => clearTimeout(n), IS_REACT_ACT_ENVIRONMENT: true })) vi.stubGlobal(k, v)
  // jsdom draws nothing, so it has no sizes and nothing is ever in view: both watchers are there and never call back.
  class Watcher { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('IntersectionObserver', Watcher); vi.stubGlobal('ResizeObserver', Watcher)
  w.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  w.Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const c: Call = { method: init?.method ?? 'GET', url: String(url), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }
    calls.push(c)
    const a = await answer(c)
    if (a === 'dropped') throw new TypeError('Failed to fetch')
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } })
  })
  const out = await build({
    stdin: { contents: `${imports}\nexport { BusinessProvider, useBusinessContext } from '@/components/providers/BusinessProvider'\nexport { useRead, useReader, useOnDataChanged } from '@/lib/query/use-read'\nexport { saveFetch } from '@/lib/api/save-fetch'`, resolveDir: SRC, loader: 'tsx' },
    bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', logLevel: 'silent', loader: { '.css': 'empty' }, external: ['react', 'react-dom', 'react-dom/*', 'react/jsx-runtime', 'recharts'],
    plugins: [{ name: 'kit', setup(b) {
      const fake: Record<string, string> = { '@/lib/supabase': SUPABASE, 'next/navigation': NEXT_NAV, 'next/link': NEXT_LINK, 'next/dynamic': 'export default () => () => null' }
      b.onResolve({ filter: /^(@\/lib\/supabase|next\/(navigation|link|dynamic))$/ }, a => ({ path: a.path, namespace: 'kit' }))
      b.onLoad({ filter: /.*/, namespace: 'kit' }, a => ({ contents: fake[a.path], loader: 'js', resolveDir: SRC }))
      b.onResolve({ filter: /^@\// }, a => b.resolve('./' + a.path.slice(2), { resolveDir: SRC, kind: a.kind }))
    } }],
  })
  const req = createRequire(path.resolve(SRC, '../package.json')), mod = { exports: {} as Record<string, never> }
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(req, mod, mod.exports)
  const React = req('react') as typeof import('react'), { createRoot } = req('react-dom/client') as typeof import('react-dom/client')
  const act = (React as unknown as { act?: (f: () => Promise<void>) => Promise<void> }).act ?? (req('react-dom/test-utils') as { act: (f: () => Promise<void>) => Promise<void> }).act
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const X = mod.exports as Record<string, any>
  const settle = (ms = 30) => act(async () => { await new Promise(r => setTimeout(r, ms)) })
  let root: import('react-dom/client').Root | null = null
  /** The words on the page, without the choices inside a drop-down. */
  const text = () => { const c = w.document.body.cloneNode(true) as HTMLElement; c.querySelectorAll('option,style').forEach(o => o.remove()); return c.textContent ?? '' }
  return {
    React, X, calls, kit, dom, left, settle, text,
    asked: (part: string, method = 'GET') => calls.filter(c => c.method === method && c.url.includes(part)).length,
    /** Draw these inside the providers, as the dashboard layout does. */
    async open(...els: import('react').ReactElement[]) {
      const Shell = () => (X.useBusinessContext().business ? React.createElement(React.Fragment, null, ...els) : null)   // the dashboard draws nothing until the business is known
      root = createRoot(w.document.getElementById('root')!); await act(async () => { root!.render(React.createElement(X.BusinessProvider, null, React.createElement(Shell))) }); await settle()
    },
    async press(label: string | RegExp, nth = 0) {
      const all = [...w.document.querySelectorAll('button')].filter(x => (typeof label === 'string' ? x.textContent?.trim() === label : label.test(x.textContent ?? '')))
      if (!all[nth]) throw new Error(`no button "${label}" in: ${text().slice(0, 400)}`)
      await act(async () => { all[nth].dispatchEvent(new w.MouseEvent('click', { bubbles: true })) }); await settle()
    },
    async set(el: Element | null, value: string) {
      if (!el) throw new Error('nothing to type in')
      const proto = el.tagName === 'SELECT' ? w.HTMLSelectElement.prototype : w.HTMLInputElement.prototype
      await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value); el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) }); await settle(5)
    },
    async sign(event: string, user: { id: string } | null) { await act(async () => { for (const f of [...kit.auth]) f(event, user ? { user } : null) }); await settle() },
    async run(f: () => unknown) { await act(async () => { await f() }); await settle() },
    async close() { await act(async () => { root?.unmount() }); dom.window.close(); vi.unstubAllGlobals() },
  }
}
