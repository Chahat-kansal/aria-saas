import { describe, it, expect } from 'vitest'
import { build } from 'esbuild'
import path from 'path'

// FIX-MONEY-1 P6 — "No active staff found. Add staff members first." had no link.
// This repo's vitest cannot parse .tsx (jsx: preserve), so the component is compiled with esbuild
// (react/next left external) and its real rendered HTML is asserted — not its source text.
// MUTATION CHECK: remove the <Link> and this goes red.
describe('RosterGrid empty state', () => {
  it('renders a link to the staff page', async () => {
    const out = await build({
      entryPoints: [path.resolve(__dirname, 'RosterGrid.tsx')], bundle: true, write: false, format: 'cjs',
      platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', 'next', 'next/*'],
      alias: { '@': path.resolve(__dirname, '../..') }, logLevel: 'silent',
    })
    const { createRequire } = await import('module')
    const req = createRequire(path.resolve(__dirname, '../../../package.json'))
    const mod = { exports: {} as Record<string, unknown> }
    new Function('require', 'module', 'exports', out.outputFiles[0].text)(req, mod, mod.exports)
    const RosterGrid = (mod.exports.default ?? mod.exports) as (props: Record<string, unknown>) => import('react').ReactElement
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const html = renderToStaticMarkup(createElement(RosterGrid, {
      weekDays: ['2027-01-04', '2027-01-05'], staff: [], shifts: [], leave: [], availability: [],
      onCellClick: () => {}, onShiftEdit: () => {}, onShiftDelete: () => {},
    }))
    expect(html).toContain('No active staff found.')
    expect(html).toMatch(/<a [^>]*href="\/dashboard\/staff"[^>]*>Add staff members first\.<\/a>/)
    expect(html).not.toMatch(/undefined|NaN|\[object/)
  })
})
