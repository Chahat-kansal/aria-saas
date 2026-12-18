import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// LIVE-REPAIR-5 B10 — GET /api/pos/modifier-groups returns { groups }; the page read d.ok/d.data and
// always showed an empty list. Static wiring check. MUTATION CHECK: restore `if (d.ok) setGroups(d.data ?? [])` → red.
describe('modifier manager reads groups', () => {
  it('reads d.groups, which the route returns', () => {
    const src = readFileSync(join(__dirname, 'page.tsx'), 'utf8')
    const fn = src.slice(src.indexOf('async function loadGroups'), src.indexOf('const handleReorder'))
    expect(fn).toContain('setGroups(d.groups)')
    expect(fn).not.toContain('d.data')
    const route = readFileSync(join(process.cwd(), 'src/app/api/pos/modifier-groups/route.ts'), 'utf8')
    expect(route).toContain('NextResponse.json({ groups: enriched })')
  })
})
