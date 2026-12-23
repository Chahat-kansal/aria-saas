import { describe, it, expect } from 'vitest'
import { build } from 'esbuild'
import path from 'path'

/**
 * TEAM-2 — the two ends of a question about hours, as they are actually drawn. This repo's vitest cannot parse .tsx, so the
 * component is compiled with esbuild and its rendered HTML is asserted (the way roster-grid-empty.test.ts does it).
 * The owner's button sits on the dashboard's timesheet check, which the phone-pass browser run could not draw; this is its proof.
 * MUTATION CHECK: drop the first name from the owner's button and this goes red.
 */
async function load() {
  const out = await build({
    entryPoints: [path.resolve(__dirname, 'HoursQuestions.tsx')], bundle: true, write: false, format: 'cjs',
    platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', 'next', 'next/*'],
    alias: { '@': path.resolve(__dirname, '../..') }, logLevel: 'silent',
  })
  const { createRequire } = await import('module')
  const req = createRequire(path.resolve(__dirname, '../../../package.json'))
  const mod = { exports: {} as Record<string, (props: Record<string, unknown>) => import('react').ReactElement> }
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(req, mod, mod.exports)
  return mod.exports
}

describe('a question about hours, on screen', () => {
  it('the owner sees one button, named for the person, 44px tall', async () => {
    const { AskAboutHours } = await load()
    const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server')
    const html = renderToStaticMarkup(createElement(AskAboutHours, { sheetId: 'ts1', first: 'Sam', onAsked: () => {} }))
    expect(html).toMatch(/^<button type="button"[^>]*min-height:44px[^>]*>Ask Sam<\/button>$/)
  })
  it('the staff member sees the question in full, the day it is about, and a labelled box to answer in', async () => {
    const { HoursQuestions } = await load()
    const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server')
    const html = renderToStaticMarkup(createElement(HoursQuestions, { questions: [{ sheet_id: 'ts1', clock_in: '2026-12-21T22:00:00Z', text: 'Did you stay back to close?', at: 'x' }], tz: 'Australia/Melbourne', onAnswered: () => {} }))
    expect(html).toContain('Your manager asked about Tuesday')
    expect(html).toContain('“Did you stay back to close?”')
    expect(html).toMatch(/<label[^>]*><span[^>]*>Your answer<\/span><textarea/)
    expect(html).toContain('Send my answer')
    expect(html).not.toMatch(/undefined|null|NaN/)
    // Nothing to answer: nothing is drawn.
    expect(renderToStaticMarkup(createElement(HoursQuestions, { questions: [], tz: null, onAnswered: () => {} }))).toBe('')
  })
})
