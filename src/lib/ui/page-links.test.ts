import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * FEAT-186 — every address written into a screen is a page. A finished job on the owner's phone opened
 * /dashboard/reports/<id>, which has never existed. Reads string literals that start with /dashboard, /owner or /pos.
 */
const files = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : [] })
/** Walk the app folder one address part at a time; a [folder] takes anything. */
export function isPage(path: string, dir = 'src/app'): boolean {
  const parts = path.split('/').filter(Boolean)
  const walk = (d: string, i: number): boolean => {
    if (i === parts.length) return existsSync(join(d, 'page.tsx')) || existsSync(join(d, 'route.ts'))
    return readdirSync(d).filter(f => statSync(join(d, f)).isDirectory()).some(f => (f === parts[i] || /^\[/.test(f) ? walk(join(d, f), i + 1) : /^\(/.test(f) ? walk(join(d, f), i) : false))
  }
  return walk(dir, 0)
}

describe('links inside the owner’s screens', () => {
  it('go to pages that exist', () => {
    const bad = new Set<string>()
    for (const f of [...files('src/app'), ...files('src/components')]) {
      const src = readFileSync(f, 'utf8')
      // href="/x", push('/x'), open('/x' — an address ending in / has an id added to it.
      for (const m of src.matchAll(/(?:href=\{?|href:\s*|\.push\(|router\.replace\(|window\.open\(|location\.href\s*=\s*)\s*["'`](\/(?:dashboard|pos)[^"'`?#]*)(["'`?#])/g)) {
        const path = m[1].replace(/\$\{[^}]*\}?/g, 'x'), open = m[1].endsWith('/') ? path + 'x' : path
        if (!isPage(open)) bad.add(f + ' → ' + m[1])
      }
    }
    expect([...bad]).toEqual([])
  })
})
