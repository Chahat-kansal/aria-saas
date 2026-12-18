import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// LIVE-REPAIR-5 B2 — PUT /api/pos/menu-config matches on (business_id, menu_key) and 400s without
// menu_key; "Set as default" sent only {id, is_default}. Static wiring check (not run in a browser).
// MUTATION CHECK: drop `menu_key: ...` from setAsDefault's body → red.
describe('menu builder Set as default sends menu_key', () => {
  it('setAsDefault body carries the menu’s key', () => {
    const src = readFileSync(join(__dirname, 'MenuBuilderClient.tsx'), 'utf8')
    const fn = src.slice(src.indexOf('async function setAsDefault'), src.indexOf('async function deleteMenu'))
    expect(fn).toMatch(/menu_key:\s*configs\.find\(c => c\.id === id\)\?\.menu_key/)
    const route = readFileSync(join(process.cwd(), 'src/app/api/pos/menu-config/route.ts'), 'utf8')
    expect(route).toContain("if (!menuKey) return NextResponse.json({ error: 'Missing menu_key' }")
  })
})
