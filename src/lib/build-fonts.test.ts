import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const { urls } = createRequire(import.meta.url)(process.cwd() + '/scripts/fonts/refresh.cjs') as { urls: () => string[] }
describe('a build does not ask Google for its fonts', () => {
  const css = JSON.parse(readFileSync('scripts/fonts/css.json', 'utf8')) as Record<string, string>
  it('every font the app uses is kept here (after a change: node scripts/fonts/refresh.cjs)', () => {
    expect(urls().length).toBeGreaterThan(4); expect(Object.keys(css).sort()).toEqual(urls().sort())
  })
  it('every file named is here, and none is asked for outside', () => {
    const files = Object.values(css).flatMap(c => [...c.matchAll(/url\(([^)]+)\)/g)].map(m => m[1]))
    expect(files.length).toBeGreaterThan(10)
    for (const f of files) expect(f.startsWith('FONTS/') && existsSync('scripts/fonts/' + f.slice(6)), f).toBe(true)
  })
  it('the build hands them over', () => expect(readFileSync('scripts/next-build.mjs', 'utf8')).toContain('NEXT_FONT_GOOGLE_MOCKED_RESPONSES: file'))
})
