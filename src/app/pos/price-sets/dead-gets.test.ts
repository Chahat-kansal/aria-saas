import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

// FIX-ROUND-5 P4 — two pages GET routes that never existed (found in FIX-ROUND-4B's sweep).
// Every /api path these pages fetch must resolve to a real route file.

const root = process.cwd()
const read = (f: string) => readFileSync(join(root, f), 'utf8')
function apiPathsIn(src: string): string[] {
  return [...src.matchAll(/fetch\(\s*[`'"](\/api\/[a-z0-9\-/]+)/g)].map(m => m[1].replace(/\/$/, ''))
}
function routeExists(p: string): boolean {
  return existsSync(join(root, 'src/app', p, 'route.ts'))
}

describe('no dead GETs on the price-sets and purchase-order print pages', () => {
  // price-sets' only remaining /api calls are its write calls, kept behind PRICE_SETS_WRITABLE = false
  // for the day a write route ships (asserted below); its READ no longer touches /api at all.
  for (const f of ['src/app/print/purchase-order/[id]/page.tsx']) {
    it(`${f}: every fetched /api path has a route`, () => {
      const paths = apiPathsIn(read(f))
      for (const p of paths) expect({ p, exists: routeExists(p) }).toEqual({ p, exists: true })
    })
  }
  it('price sets read the owner-scoped table directly (as the product editor does), columns the page shows only', () => {
    const s = read('src/app/pos/price-sets/page.tsx')
    const loader = s.slice(s.indexOf('async function load()'), s.indexOf('async function save()'))
    expect(loader).not.toContain('/api/pos/price-sets')
    expect(loader).not.toContain('fetch(')
    expect(s).toContain(".select('id, name, description, is_default, sort_order, outlet_name')")
    expect(s).toContain(".eq('business_id', bid)")
    expect(s).toContain("if (readErr) setLoadError(")
  })
  it('price-set writes say honestly that they cannot be saved (no write path exists)', () => {
    const s = read('src/app/pos/price-sets/page.tsx')
    expect(s).toContain('const PRICE_SETS_WRITABLE = false')
    // the dead write calls cannot run while the flag is false
    expect(s).toMatch(/async function save\(\) \{\n    if \(!PRICE_SETS_WRITABLE\) return/)
    expect(s).toMatch(/async function del\(id: string\) \{\n    if \(!PRICE_SETS_WRITABLE\) return/)
    expect(s).toContain('disabled={!PRICE_SETS_WRITABLE ||')
    expect(s).toContain("can&apos;t be saved yet")
  })
  it('the PO print reads the business name from /api/settings/business, whose GET returns { business }', () => {
    expect(read('src/app/print/purchase-order/[id]/page.tsx')).toContain("fetch('/api/settings/business')")
    const route = read('src/app/api/settings/business/route.ts')
    expect(route).toContain('export const GET')
    expect(route).toContain('return NextResponse.json({ business: biz ?? null })')
    expect(route).toMatch(/select\('id, name, [^']*\babn\b/)
  })
})
