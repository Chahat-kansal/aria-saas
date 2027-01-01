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
  // MS-PRICE (1 Jan 2027) — /api/pos/price-sets exists now, with all four methods. The two checks that the page reads the table itself and
  // says nothing can be saved were true of a page with no route; they are replaced by the check that every path and method it uses is there.
  for (const f of ['src/app/pos/price-sets/page.tsx', 'src/app/print/purchase-order/[id]/page.tsx']) {
    it(`${f}: every fetched /api path has a route`, () => {
      const paths = apiPathsIn(read(f))
      for (const p of paths) expect({ p, exists: routeExists(p) }).toEqual({ p, exists: true })
    })
  }
  it('price sets are read, made, changed and deleted through a route that has each of them, and only for this business', () => {
    const page = read('src/app/pos/price-sets/page.tsx'), route = read('src/app/api/pos/price-sets/route.ts')
    for (const m of ['GET', 'POST', 'PATCH', 'DELETE']) expect(route).toContain(`export const ${m} = withBusinessContext(`)
    expect(page).not.toContain('PRICE_SETS_WRITABLE'); expect(page).not.toContain("can&apos;t be saved yet")
    for (const q of route.match(/from\('pos_(price_sets|product_prices)'\)[^\n]*/g) ?? []) expect(q).toMatch(/business_id|upsert\(/)
  })
  it('the PO print reads the business name from /api/settings/business, whose GET returns { business }', () => {
    expect(read('src/app/print/purchase-order/[id]/page.tsx')).toContain("fetch('/api/settings/business')")
    const route = read('src/app/api/settings/business/route.ts')
    expect(route).toContain('export const GET')
    expect(route).toContain('return NextResponse.json({ business: biz ?? null })')
    expect(route).toMatch(/select\('id, name, [^']*\babn\b/)
  })
})
