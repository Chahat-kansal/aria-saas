import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// LIVE-REPAIR-5 B4 — /api/pos/inventory has GET + PATCH only; the page POSTed {quantity_change}
// (405). It now PATCHes {product_id, outlet_id, adjustment}. Static wiring check.
// MUTATION CHECK: restore method 'POST' / quantity_change → red.
describe('inventory page adjustment uses the PATCH handler', () => {
  it('PATCHes with outlet_id + adjustment', () => {
    const src = readFileSync(join(__dirname, 'page.tsx'), 'utf8')
    const fn = src.slice(src.indexOf('async function submitAdjust'), src.indexOf('const filtered ='))
    expect(fn).toContain("method: 'PATCH'")
    expect(fn).toContain('outlet_id: outlet.id')
    expect(fn).toContain('adjustment: Number(adjustForm.qty)')
    const route = readFileSync(join(process.cwd(), 'src/app/api/pos/inventory/route.ts'), 'utf8')
    expect(route).toMatch(/export const PATCH/)
    expect(route).not.toMatch(/export const POST/)
  })
})
