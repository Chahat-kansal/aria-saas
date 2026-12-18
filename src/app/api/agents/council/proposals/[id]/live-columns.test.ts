import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

// LIVE-REPAIR-3 — agent_council_proposals has NO `reviewed_at` column (live information_schema,
// 18 Dec 2026). Writing it made every owner approve/reject update fail; the error used to be
// discarded, so the decision was never recorded. Source assertion, labelled as one.
// MUTATION: put `reviewed_at` back into either update -> red.
describe('council proposal writes use only live columns', () => {
  it('never writes reviewed_at', () => {
    const src = fs.readFileSync(path.join(__dirname, 'route.ts'), 'utf8')
    expect(src).not.toMatch(/reviewed_at/)
  })
})
