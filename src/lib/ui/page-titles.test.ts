// FIX-SWEEP-B (20 Dec 2026) — rail for per-page browser tab titles. Every owner page directory (dashboard +
// profile) either has a layout.tsx that exports its title from PAGE_TITLES, or is under a named exemption.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { PAGE_TITLES, TITLE_EXEMPT_PREFIXES } from './page-titles'

const app = join(__dirname, '..', '..', 'app')

function pageDirs(dir: string): string[] {
  const out: string[] = []
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) out.push(...pageDirs(p))
  }
  if (existsSync(join(dir, 'page.tsx'))) out.push(dir)
  return out
}

const routes = [...pageDirs(join(app, 'dashboard')), ...pageDirs(join(app, 'profile'))]
  .map(d => '/' + relative(app, d).split('\\').join('/'))
  .filter(r => !r.includes('['))
  .filter(r => !TITLE_EXEMPT_PREFIXES.some(p => r === p || r.startsWith(p + '/')))

describe('every owner page has its own tab title', () => {
  it('found the pages (sanity: the walk is not empty)', () => {
    expect(routes.length).toBeGreaterThan(80)
  })
  it.each(routes)('%s', route => {
    expect(PAGE_TITLES[route], `no title for ${route}`).toBeTruthy()
    const layout = route === '/dashboard' ? join(app, 'dashboard', 'layout.tsx') : join(app, route.slice(1), 'layout.tsx')
    const src = readFileSync(layout, 'utf8')
    expect(src).toContain(`PAGE_TITLES['${route}']`)
    expect(src).toMatch(/export const metadata/)
  })
  it('titles are distinct, so tabs can be told apart', () => {
    const vals = Object.values(PAGE_TITLES)
    expect(new Set(vals).size).toBe(vals.length)
  })
  it('the root layout still wraps titles in the product template', () => {
    expect(readFileSync(join(app, 'layout.tsx'), 'utf8')).toMatch(/template: '%s \| Aria/)
  })
})
