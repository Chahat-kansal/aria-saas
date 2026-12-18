import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// LIVE-REPAIR-5 B12 — the transition route updates pos_inventory_transfer_items by u.id; Reconcile
// sent [{variance_reason}] with no id (.eq('id', undefined)). It now loads the transfer's lines and
// sends each line id. Static wiring check. MUTATION CHECK: restore `item_updates: [{ variance_reason: reason }]` → red.
describe('transfers Reconcile sends line ids', () => {
  it('maps the transfer lines to {id, variance_reason}', () => {
    const src = readFileSync(join(__dirname, 'page.tsx'), 'utf8')
    expect(src).toContain('lines.map(l => ({ id: l.id, variance_reason: reason }))')
    expect(src).not.toContain('item_updates: [{ variance_reason: reason }]')
    const route = readFileSync(join(process.cwd(), 'src/app/api/pos/transfers/[id]/transition/route.ts'), 'utf8')
    expect(route).toContain(".eq('id', u.id)")
  })
})
