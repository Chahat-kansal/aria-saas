import { describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
/** TEAM-8 — the site's clean-ups remove the old site-wide worker and none of the app's own. MUTATIONS: take '/staff/' out of the list; put the plain unregister back in any of the three. */
import { APP_WORKER_SCOPES, isAppWorker } from './app-workers'

const SRC = join(__dirname, '..'), walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(d, e.name)] : []))
const code = walk(SRC).map(f => ({ f, t: readFileSync(f, 'utf8') }))
const at = (scope: string) => ({ scope: 'https://www.ariaos.site' + scope, unregister: vi.fn(async () => true) })
const browser = () => { const own = APP_WORKER_SCOPES.map(at), old = [at('/'), at('/dashboard/staff/')], drop: string[] = []; return { own, old, drop, navigator: { onLine: true, serviceWorker: { getRegistrations: async () => [...own, ...old] } }, caches: { keys: async () => ['aria-os-v3', 'staff-v1-pages', 'aria-owner-v1'], delete: async (k: string) => { drop.push(k); return true } } } }
const gone = (b: ReturnType<typeof browser>) => ({ own: b.own.filter(r => r.unregister.mock.calls.length).map(r => r.scope), old: b.old.filter(r => r.unregister.mock.calls.length).length })

describe('the app’s own workers', () => {
  it('every worker the code registers is on the list, and nothing on the list is made up', () => {
    const made = code.flatMap(({ t }) => [...t.matchAll(/serviceWorker\s*\.register\(\s*'([^']+)'\s*,\s*\{\s*scope:\s*'([^']+)'/g)].map(m => m[2])), all = code.flatMap(({ t }) => [...t.matchAll(/serviceWorker\s*\??\.register\(/g)])
    expect(made.length).toBe(all.length); expect([...new Set(made)].sort()).toEqual([...APP_WORKER_SCOPES].sort())
  })
  it('knows them by where they start', () => { expect(isAppWorker('https://x.co/staff/')).toBe(true); for (const s of ['/', '/dashboard/staff/', '/x/owner/']) expect(isAppWorker('https://x.co' + s), s).toBe(false) })
  it('the plain script in the page leaves them alone and removes the old one', async () => {
    const t = readFileSync(join(SRC, 'app/layout.tsx'), 'utf8'), raw = t.slice(t.indexOf('__html: `') + 9, t.indexOf('`}}', t.indexOf('__html: `')))
    // Read as the page sends it: the values put in, and the backslashes taken once.
    const js = (new Function('APP_WORKER_SCOPES', 'process', 'return `' + raw + '`') as (s: unknown, p: unknown) => string)(APP_WORKER_SCOPES, process), b = browser()
    const window = { caches: b.caches, addEventListener() {}, location: { reload() {} } }
    new Function('navigator', 'window', 'caches', 'document', 'sessionStorage', 'location', js)(b.navigator, window, b.caches, { addEventListener() {}, getElementById: () => null, querySelector: () => null }, { getItem: () => null, setItem() {} }, window.location)
    await new Promise(r => setTimeout(r, 10)); expect(gone(b)).toEqual({ own: [], old: 2 }); expect(b.drop).toEqual(['aria-os-v3'])
  })
  it('so does the repair after a page’s code is missing', async () => {
    const b = browser(), reload = vi.fn(); vi.stubGlobal('navigator', b.navigator); vi.stubGlobal('window', { caches: b.caches, location: { reload } }); vi.stubGlobal('caches', b.caches); vi.stubGlobal('sessionStorage', { getItem: () => null, setItem() {} })
    try { await (await import('./chunk-recovery')).purgeAndReload(); expect(gone(b)).toEqual({ own: [], old: 2 }); expect(b.drop).toHaveLength(3); expect(reload).toHaveBeenCalledOnce() } finally { vi.unstubAllGlobals() }
  })
  it('nothing else in the code removes workers without asking the list', () => { for (const { f, t } of code) if (/\.unregister\(\)/.test(t)) expect(t, f).toMatch(/filter\(r => !isAppWorker\(r\.scope\)\)\.map\(r => r\.unregister|if \(!keep\) regs/) })
})
