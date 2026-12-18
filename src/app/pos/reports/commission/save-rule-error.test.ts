import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// LIVE-REPAIR-5 B8 (partial) — Save Rule closed the modal whatever the route said. It now keeps it
// open and shows the error. Static wiring check. MUTATION CHECK: restore `.then(() => { setShowAddRule(false); load(); })` → red.
describe('commission Add Rule surfaces errors', () => {
  it('checks r.ok before closing', () => {
    const src = readFileSync(join(__dirname, 'page.tsx'), 'utf8')
    const at = src.indexOf("fetch('/api/pos/commission-rules'")
    const block = src.slice(at, at + 600)
    expect(block).toContain('if (!r.ok)')
    expect(block).toContain("alert('Rule not saved: '")
  })
})
