/**
 * TEAM-8 — a phone downloads English only. The other languages are files of their own, made from portal-words.ts, and come when one is chosen.
 * MUTATIONS (each red): a page imports portal-words.ts for more than its types; a word changed without making the files again; the shell stops waiting for the words;
 * a choice kept though its words never came; the early answer not used.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { build, type Plugin } from 'esbuild'
import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LANGS } from './portal-words'
import { filesOf } from './portal-words-made'
import { WORD_FILES } from './portal-words-files'
import { EARLY_WORDS } from './portal-words-load'

const SRC = path.resolve(__dirname, '../..'), req = createRequire(path.resolve('package.json')), PAGES = ['', 'schedule/', 'timesheets/', 'wallet/', 'messages/', 'more/', 'leave/', 'availability/'].map(p => `@/app/staff/portal/${p}page`)
const signedIn: Plugin = { name: 'signed-in', setup(b) { b.onResolve({ filter: /^@\/lib\/supabase$/ }, () => ({ path: 'sb', namespace: 'x' })); b.onLoad({ filter: /.*/, namespace: 'x' }, () => ({ contents: 'export const supabase = { auth: { getSession: async () => ({ data: { session: {} } }), signOut: async () => ({}) } }' })) } }
const make = (contents: string, plugins: Plugin[] = []) => build({ stdin: { contents, resolveDir: SRC, loader: 'tsx' }, bundle: true, write: false, metafile: true, minify: false, charset: 'utf8', format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', 'next', 'next/*', '@supabase/*'], alias: { '@': SRC }, plugins, logLevel: 'silent' })

it('the language files are up to date (if not: npx tsx scripts/staff-words.ts)', () => {
  const { files, list } = filesOf(); expect([...files].filter(([p, t]) => readFileSync(p, 'utf8') !== t).map(([p]) => p), 'run npx tsx scripts/staff-words.ts').toEqual([]); expect(readFileSync(path.resolve(__dirname, 'portal-words-files.ts'), 'utf8')).toBe(list); expect(Object.keys(WORD_FILES)).toEqual(LANGS.map(l => l.code).filter(c => c !== 'en'))
})
it('the first download has no second language in it, on any main page', async () => {
  const out = await make([`export * as shell from '@/app/staff/StaffShell'`, ...PAGES.map((p, i) => `export * as p${i} from '${p}'`)].join('\n')), read = Object.keys(out.metafile!.inputs)
  expect(read.filter(f => /portal-words(-made)?\.ts$|staff-words\/.*\.json$/.test(f))).toEqual([]); expect(read.some(f => f.endsWith('portal-lang.ts'))).toBe(true)
  // What is left of other scripts is each language's own name, Nepali days and months, and the Arabic am and pm: a few hundred letters.
  expect((out.outputFiles![0].text.match(/[\u0600-\u06ff\u0900-\u097f\u4e00-\u9fff]/g) ?? []).length).toBeLessThan(700)
}, 60_000)

type Win = { __staffWords?: { lang: string; words: Promise<unknown> } }
const HI = () => JSON.parse(readFileSync('public/staff-words/hi.json', 'utf8')) as Record<string, string>
let shut: () => void = () => {}
/** The real shell and its menu, with More inside, on a phone set to `lang`. Every text that is ever drawn is kept in `seen`. */
async function phone(lang: string, answer: () => Promise<Response>, early = false) {
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="a"></div></body></html>', { url: 'http://localhost/staff/portal/more' }), w = dom.window, asked: string[] = [], seen = new Set<string>()
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'HTMLElement', 'Node', 'CustomEvent', 'Event'] as const) vi.stubGlobal(k, k === 'window' ? w : (w as unknown as Record<string, unknown>)[k])
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'x', maxTouchPoints: 0 }); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); w.localStorage.setItem('aria-staff-lang', lang)
  vi.stubGlobal('fetch', async (url: string, o: { method?: string } = {}) => { asked.push((o.method ?? 'GET') + ' ' + url); if (url.startsWith('/staff-words/')) return answer(); return new Response(url.includes('count=1') ? '{"chat":0,"notices":0}' : url.endsWith('/more') ? '{"used":{}}' : '{"permissions":[],"on":false}', { status: 200 }) })
  if (early) new Function(EARLY_WORDS)()
  const Link = ({ href, children, ...p }: { href: string; children: unknown }) => React.createElement('a', { href, ...p }, children as never), React = req('react') as typeof import('react')
  const out = await make(`export { default as Shell } from '@/app/staff/StaffShell'; export { default as Page } from '@/app/staff/portal/more/page'`, [signedIn]), mod = { exports: {} as Record<string, never> }
  new Function('require', 'module', 'exports', out.outputFiles![0].text)((id: string) => (id === 'next/navigation' ? { usePathname: () => '/staff/portal/more', useRouter: () => ({ push() {}, replace() {} }) } : id === 'next/link' ? { __esModule: true, default: Link } : id.startsWith('@supabase/') ? {} : req(id)), mod, mod.exports)
  const box = w.document.getElementById('a')!, note = () => { const t = w.document.createTreeWalker(box, 4); let n; while ((n = t.nextNode())) if (!n.parentElement?.closest('[translate="no"]')) seen.add(n.textContent ?? '') }
  const eye = new w.MutationObserver(note); eye.observe(box, { childList: true, subtree: true, characterData: true })
  const { createRoot } = req('react-dom/client') as typeof import('react-dom/client'), { act } = req('react-dom/test-utils') as { act: (f: () => Promise<void> | void) => Promise<void> }, root = createRoot(box); shut = () => { eye.disconnect(); root.unmount() }
  const rest = (ms = 40) => act(async () => { await new Promise(r => setTimeout(r, ms)) })
  await act(async () => { root.render(React.createElement(mod.exports.Shell, null, React.createElement(mod.exports.Page))) }); await rest()
  const pick = async (l: string) => { const s = box.querySelector<HTMLSelectElement>('[data-testid="language"]')!; await act(async () => { Object.getOwnPropertyDescriptor(w.HTMLSelectElement.prototype, 'value')!.set!.call(s, l); s.dispatchEvent(new w.Event('change', { bubbles: true })) }); await rest() }
  return { box, seen, asked, rest, pick, w, words: () => asked.filter(a => a.includes('/staff-words/')), lang: () => [w.document.documentElement.lang, w.localStorage.getItem('aria-staff-lang')] }
}
afterEach(() => { shut(); shut = () => {}; vi.unstubAllGlobals() })
const english = (s: Set<string>) => [...s].filter(t => /[A-Za-z]{3}/.test(t.replace(/RSA|PIN|PDF|My shifts|Aria/g, '')))
describe('a phone set to another language', () => {
  it('waits for its words and never shows English first; then the menu and the page are both in it', async () => {
    let come: (r: Response) => void = () => {}; const p = await phone('hi', () => new Promise(r => { come = r })); expect(p.box.querySelector('nav')).toBeNull(); expect([...p.seen]).toEqual([])
    come(new Response(JSON.stringify(HI()))); await p.rest(80); expect(p.box.querySelector('nav')!.textContent).toContain(HI()['Shifts']); expect(english(p.seen).filter(t => t !== 'Sign out of all my phones' /* English in every language for now */)).toEqual([]); expect(p.lang()).toEqual(['hi', 'hi']); expect(p.words()).toHaveLength(1)
  }, 60_000)
  it('uses the words the first answer already asked for, once', async () => { const p = await phone('hi', async () => new Response(JSON.stringify(HI())), true); expect(p.box.textContent).toContain(HI()['Everyone, groups and one-to-one. It is in your inbox.']); expect(p.words()).toHaveLength(1); expect((p.w as unknown as Win).__staffWords).toBeUndefined() }, 60_000)
  it('words that cannot load: the app is in English, says which language is missing, and Try again brings it', async () => {
    let up = false; const p = await phone('hi', async () => (up ? new Response(JSON.stringify(HI())) : new Response('{}', { status: 200 }))); expect(p.box.querySelector('nav')!.textContent).toContain('Shifts'); expect(p.lang()).toEqual(['en', 'hi']); expect(p.box.querySelector<HTMLSelectElement>('[data-testid="language"]')!.value).toBe('en'); expect(p.box.querySelector('[data-testid="load-failed"]')!.textContent).toContain('हिन्दी could not be loaded.')
    up = true; p.w.dispatchEvent(new p.w.Event('online')); await p.rest(80); expect(p.box.querySelector('nav')!.textContent).toContain(HI()['Shifts']); expect(p.box.querySelector('[data-testid="load-failed"]')).toBeNull(); expect(p.lang()).toEqual(['hi', 'hi'])
  }, 60_000)
  it('English asks for nothing; a choice that fails changes nothing, and neither the phone nor the chat is told of it', async () => {
    let up = false; const p = await phone('en', async () => { if (!up) throw new TypeError('no signal'); return new Response(JSON.stringify(HI())) }); expect(p.words()).toEqual([]); await p.pick('hi'); expect(p.lang()).toEqual(['en', 'en']); expect(p.asked.some(a => a.startsWith('POST'))).toBe(false); expect(p.box.querySelector('[data-testid="load-failed"]')).toBeTruthy()
    up = true; await p.pick('hi'); expect(p.lang()).toEqual(['hi', 'hi']); expect(p.asked.filter(a => a.startsWith('POST'))).toEqual(['POST /api/staff/portal/chat']); await p.pick('en'); expect(p.lang()).toEqual(['en', 'en'])
  }, 60_000)
})
