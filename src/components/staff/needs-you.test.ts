import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import path from 'path'

/**
 * TEAM-2 — the "Needs you" list shows five rows. When several people ask for one shift, each of them is a row of its own, and the
 * one button that sets them side by side used to sit behind "Show more". Compiled with esbuild and drawn in jsdom, as staff-app does.
 * MUTATION CHECK: put the asked-for shifts back after the single requests and this goes red.
 */
const claim = (i: number) => ({ id: 'r' + i, words: `Person ${i} wants the open shift`, message: null, cost_change_cents: 17500, cost_known: true })
const shift = (id: string, asked: number) => ({ id, start: '2026-12-29T08:00', end: '2026-12-29T13:00', role: 'Barista', asked })
const attention = {
  today: '2026-12-24', timezone: 'Australia/Melbourne', cant_work: [], requests: [1, 2, 3, 4, 5, 6].map(claim), with_colleague: 0, open: [shift('quiet', 0), shift('wanted', 6)],
  not_confirmed: [], late_now: [], on_now: [], leave: [], papers: [], sheets: { look: 0, clean: 0, weeks: [] },
  labour: { from: '', to: '', worked_cents: 0, unknown_pay: 0, hours: 0, sales: 0, pct: null, days: [] },
}
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' })
beforeAll(() => {
  vi.stubGlobal('window', dom.window); vi.stubGlobal('self', dom.window); vi.stubGlobal('document', dom.window.document); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => attention }))
})
afterAll(() => { vi.unstubAllGlobals() })

describe('what the team needs from the owner', () => {
  it('a shift people asked for is among the first five rows, above the single requests', async () => {
    const out = await build({
      entryPoints: [path.resolve(__dirname, 'NeedsYou.tsx')], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic',
      external: ['react', 'react-dom', 'react/jsx-runtime', 'next', 'next/*'], alias: { '@': path.resolve(__dirname, '../..') }, logLevel: 'silent',
    })
    const { createRequire } = await import('module')
    const req = createRequire(path.resolve(__dirname, '../../../package.json'))
    const mod = { exports: {} as Record<string, (props: Record<string, unknown>) => import('react').ReactElement> }
    new Function('require', 'module', 'exports', out.outputFiles[0].text)(req, mod, mod.exports)
    const { act, createElement } = req('react') as typeof import('react'), { createRoot } = req('react-dom/client') as typeof import('react-dom/client')
    const act2 = act ?? (req('react-dom/test-utils') as { act: typeof act }).act
    const root = createRoot(dom.window.document.getElementById('root')!)
    await act2(async () => { root.render(createElement(mod.exports.NeedsYou, { venue: 'Sip' })) })
    const rows = [...dom.window.document.querySelectorAll('li')].map(li => li.textContent ?? '')
    expect(rows).toHaveLength(5)
    expect(rows[0]).toMatch(/6 asked for it.*See who asked/)
    expect(rows.filter(r => /See who asked/.test(r))).toHaveLength(1)
    await act2(async () => { root.unmount() })
  })
})
