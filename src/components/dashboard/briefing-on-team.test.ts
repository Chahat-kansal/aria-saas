/**
 * TEAM-7 — a brief that arrives by itself is a small pill on the Team pages and the card everywhere else; pressed, or asked for, it is the card.
 * The real component in a DOM (compiled with esbuild, as catch-render.test.ts), with its data, page address and animation replaced.
 * MUTATION CHECK: make briefingStaysSmall answer false → the first four go red; make it ignore `asked` → "pressed" and "the Briefing button" go red;
 * make it answer true for every page → "every other page" goes red.
 */
import path from 'node:path'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { briefingStaysSmall } from '@/lib/aria/briefing-display'

const g = globalThis as Record<string, unknown>
const STUBS: Record<string, string> = {
  'next/navigation': 'module.exports = { useRouter: () => ({ push() {} }), usePathname: () => globalThis.__path }',
  'next/link': "module.exports = { __esModule: true, default: p => require('react').createElement('a', { href: p.href, className: p.className }, p.children) }",
  'framer-motion': "const R = require('react'); const div = ({ initial, animate, exit, transition, ...p }) => R.createElement('div', p); module.exports = { motion: { div }, AnimatePresence: p => p.children }",
  '@/lib/motion': 'module.exports = { moreSprings: {} }',
  '@/lib/api/save-fetch': 'module.exports = { saveFetch: async () => ({ ok: true }) }',
  '@/lib/query/use-read': 'const read = (...a) => globalThis.__read(...a); module.exports = { useReader: () => read }',
  '@/components/providers/BusinessProvider': "const v = { business: { id: 'b1', owner_name: 'Sam Lee' } }; module.exports = { useBusinessContext: () => v }",
}
type Mod = { DailyBriefingModal: () => unknown; showAriaBriefing: () => void }
let mod: Mod, unmount = () => {}
let act: (f: () => unknown) => Promise<void>, R: typeof import('react'), draw: () => void
const req = createRequire(path.resolve('package.json'))
const text = () => document.body.textContent ?? '', card = () => text().includes('Aria Daily Brief'), pill = () => text().includes('Your brief is ready')
const press = (t: string) => act(async () => { ([...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(t)) as HTMLButtonElement).click() })
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
async function open(at: string) {
  g.__path = at
  const { createRoot } = req('react-dom/client') as typeof import('react-dom/client'), box = document.createElement('div'); document.body.appendChild(box)
  const root = createRoot(box); draw = () => root.render(R.createElement(mod.DailyBriefingModal as never)); await act(async () => draw())
  unmount = () => { void act(() => { root.unmount() }); box.remove() }
}
const goTo = async (at: string) => { g.__path = at; await act(async () => draw()) }

beforeEach(async () => {
  if (!mod) {
    const out = await build({
      entryPoints: ['src/components/dashboard/DailyBriefingModal.tsx'], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react/jsx-runtime'], alias: { '@': path.resolve('src') }, logLevel: 'silent',
      plugins: [{ name: 'stubs', setup(b) { b.onResolve({ filter: /.*/ }, a => (a.path in STUBS ? { path: a.path, namespace: 'stub' } : undefined)); b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: STUBS[a.path], loader: 'js', resolveDir: process.cwd() })) } }],
    })
    const { JSDOM } = await import('jsdom'), d = new JSDOM('<!doctype html><body></body>', { url: 'https://ariaos.test/', pretendToBeVisual: true })
    for (const k of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'Event', 'CustomEvent', 'localStorage']) g[k] = k === 'window' ? d.window : (d.window as unknown as Record<string, unknown>)[k]
    g.IS_REACT_ACT_ENVIRONMENT = true; R = req('react') as typeof import('react'); act = (req('react-dom/test-utils') as { act: typeof act }).act
    const m = { exports: {} as Record<string, unknown> }; new Function('require', 'module', 'exports', out.outputFiles[0]!.text)(req, m, m.exports); mod = m.exports as unknown as Mod
  }
  localStorage.clear(); vi.useFakeTimers()
  g.__read = async () => ({ recommendations: [{ id: 'r1', priority: 'high', category: 'stock', title: 'Milk runs out today', description: 'Four left and twelve go on a Saturday.', action_label: 'Order', action_type: 'reorder', action_payload: {} }] })
})
afterEach(() => { unmount(); vi.useRealTimers() })

describe('the morning brief on the Team pages', () => {
  it('arrives as a pill, and the page under it is not covered', async () => { for (const p of ['/dashboard/staff', '/dashboard/staff/roster']) { localStorage.clear(); await open(p); await wait(1000); expect([pill(), card()]).toEqual([true, false]); unmount(); unmount = () => {} } })
  it('while it is being made it is a pill too, on a wide screen as well', async () => {
    g.__read = () => new Promise(() => {}); await open('/dashboard/staff/roster'); await wait(100)
    expect(text()).toContain('Preparing your brief'); expect(document.querySelector('.animate-pulse.rounded-xl')).toBeNull(); expect(document.querySelector('[role=status]')!.className).not.toContain('md:hidden')
  })
  it('a card that opened by itself on Home folds to the pill on the roster, and is the card again after', async () => {
    await open('/dashboard'); await wait(1000); expect(card()).toBe(true); await goTo('/dashboard/staff/roster'); expect([pill(), card()]).toEqual([true, false]); await goTo('/dashboard/customers'); expect(card()).toBe(true)
  })
  it('pressed, it is the whole card; hidden, it is gone and the day is not dismissed', async () => {
    await open('/dashboard/staff'); await wait(1000); await press('Your brief is ready'); expect([pill(), card()]).toEqual([false, true]); expect(text()).toContain('Milk runs out today'); unmount(); localStorage.clear()
    await open('/dashboard/staff'); await wait(1000); await press('Hide briefing'); expect([pill(), card()]).toEqual([false, false]); expect(Object.keys(localStorage).some(k => k.includes('dismissed'))).toBe(false)
  })
  it('the Briefing button opens the card there, as before', async () => {
    await open('/dashboard/staff/roster'); await wait(1000); await act(async () => mod.showAriaBriefing()); await wait(1200); expect([pill(), card()]).toEqual([false, true])
  })
  it('every other page is as it was: it opens by itself', async () => {
    await open('/dashboard'); await wait(1000); expect([pill(), card()]).toEqual([false, true])
    expect(briefingStaysSmall('/dashboard/watch', false)).toBe(true); expect(briefingStaysSmall('/dashboard/watch', true)).toBe(false)
    expect(['/dashboard/staffing', '/dashboard', '/dashboard/shift-reports', null].map(p => briefingStaysSmall(p, false))).toEqual([false, false, false, false])
  })
})
