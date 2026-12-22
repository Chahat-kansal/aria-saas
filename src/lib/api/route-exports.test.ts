import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { execSync } from 'child_process'

// 19 Dec 2026: a route re-exported a constant (`export { SIGN_IN_ALERT_KIND }`). tsc and vitest were
// green, but `next build` rejects any non-route export from route.ts, so the Vercel build failed.
// `next build` cannot run on the dev box, so this rail catches it before a push.
const ALLOWED = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'runtime', 'dynamic',
  'revalidate', 'maxDuration', 'fetchCache', 'preferredRegion', 'dynamicParams', 'generateStaticParams'])
// Pre-existing exports that `next build` currently accepts; this list may only shrink.
const GRANDFATHERED = new Set<string>([]) // BUILD-FIX: lookup17Track moved to src/lib/parcels/track17.ts

export function badRouteExports(path: string, src: string): string[] {
  const bad: string[] = []
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z0-9_$]+)/gm)) {
    if (!ALLOWED.has(m[1]!) && !GRANDFATHERED.has(`${path}:${m[1]}`)) bad.push(`${path}:${m[1]}`)
  }
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const raw of m[1]!.split(',')) {
      const name = raw.trim().split(/\s+as\s+/).pop()!.trim()
      if (name && !name.startsWith('type ') && !ALLOWED.has(name)) bad.push(`${path}:${name}`)
    }
  }
  return bad
}

describe('route.ts exports only what next build accepts', () => {
  const files = execSync("git ls-files 'src/app/**/route.ts' 'src/app/**/route.tsx'", { encoding: 'utf8' }).split('\n').filter(Boolean)
  it('ANTI-VACUITY — routes were found and the checker can fail', () => {
    expect(files.length).toBeGreaterThan(500)
    expect(badRouteExports('x/route.ts', 'export { SIGN_IN_ALERT_KIND }\n')).toEqual(['x/route.ts:SIGN_IN_ALERT_KIND'])
    expect(badRouteExports('x/route.ts', 'export const FOO = 1\n')).toEqual(['x/route.ts:FOO'])
  })
  it('no route exports a non-route name', () => {
    expect(files.flatMap(f => badRouteExports(f, readFileSync(f, 'utf8')))).toEqual([])
  })
})
