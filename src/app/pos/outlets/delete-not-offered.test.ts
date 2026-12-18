import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// LIVE-REPAIR-5 B6 — /api/pos/outlets/[id] has no DELETE handler, yet the page removed the outlet from
// the list as if deleted. Deletion is parked; the page now says it is not available.
// MUTATION CHECK: restore the `fetch(..., {method:'DELETE'})` + list filter → red.
describe('outlets page does not pretend to delete', () => {
  it('deleteOutlet makes no DELETE call and does not drop the row', () => {
    const src = readFileSync(join(__dirname, 'page.tsx'), 'utf8')
    const fn = src.slice(src.indexOf('async function deleteOutlet'), src.indexOf('async function addRegister'))
    expect(fn).not.toContain("method:'DELETE'")
    expect(fn).not.toContain('setOutlets')
    expect(fn).toContain('not available')
  })
})
