import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * FIX-SWEEP-A PHASE 9 — no POS route holds its response on the AI observation.
 *
 * `ariaObserve` awaits a model call (ariaInsight) and then createDecision. FIX-SAFETY-1 P2 moved the
 * mid-sale one (cart-line-actions) into `waitUntil`; three more POS routes — a void, a cash-session
 * close, a transfer reconcile — still awaited it in-line. This rail walks every route under
 * src/app/api/pos and fails on any `ariaObserve(` that is not inside a `waitUntil((async () => {` block.
 */

function routes(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...routes(p))
    else if (name === 'route.ts') out.push(p)
  }
  return out
}

/** Index of every `ariaObserve(` call (not the import), and whether it sits inside a waitUntil IIFE. */
function observeSites(src: string): Array<{ at: number; offPath: boolean }> {
  const sites: Array<{ at: number; offPath: boolean }> = []
  for (const m of src.matchAll(/await ariaObserve\(/g)) {
    const at = m.index ?? 0
    const opener = src.lastIndexOf('waitUntil((async () => {', at)
    // the waitUntil block must not have closed before this call
    const closer = opener >= 0 ? src.indexOf('})())', opener) : -1
    sites.push({ at, offPath: opener >= 0 && closer > at })
  }
  return sites
}

const ROOT = join(process.cwd(), 'src/app/api/pos')

describe('POS routes never await the AI observation in-line', () => {
  const files = routes(ROOT)
  it('finds the routes (anti-vacuity)', () => {
    expect(files.length).toBeGreaterThan(20)
  })

  for (const rel of ['sales-history/[id]', 'cash-sessions/[id]', 'transfers/[id]/transition', 'cart-line-actions']) {
    it(rel + ' — observation kept, and off the request path', () => {
      const src = readFileSync(join(ROOT, rel, 'route.ts'), 'utf8')
      const sites = observeSites(src)
      expect(sites.length).toBeGreaterThan(0)
      for (const s of sites) expect(s.offPath).toBe(true)
      expect(src).toContain("import { waitUntil } from '@vercel/functions'")
    })
  }

  it('no POS route anywhere awaits ariaObserve outside waitUntil', () => {
    const offenders = files.filter(f => observeSites(readFileSync(f, 'utf8')).some(s => !s.offPath))
    expect(offenders.map(f => f.slice(ROOT.length))).toEqual([])
  })
})
