import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { advisorRoleLabel, ADVISOR_READOUT_HEADER } from './block-content'

// BRAIN-QUALITY-3 P4 — live 19 Dec: the owner saw "COUNCIL READ" then "GROWTH / RISK / STRATEGY /
// CONTEXT" — internal lane names. Labels are owner words now, in both renderers.
describe('advisor role labels', () => {
  it('maps every council lane to owner words and never echoes the key', () => {
    for (const r of ['growth', 'risk', 'strategy', 'context', 'GROWTH', 'mystery', null]) {
      const l = advisorRoleLabel(r as string | null)
      expect(l).not.toMatch(/^(growth|risk|strategy|context|mystery)$/i)
    }
    expect(ADVISOR_READOUT_HEADER).not.toMatch(/council/i)
  })
  it('both renderers render the label, not the raw role', () => {
    const root = join(__dirname, '..', '..', '..')
    for (const f of ['src/components/dashboard/BlockRenderer.tsx', 'src/components/aria/BlockRenderer.tsx']) {
      const src = readFileSync(join(root, f), 'utf8')
      expect(src).not.toMatch(/>\{(item|it)\.role\}</)
      expect(src).toMatch(/advisorRoleLabel\((item|it)\.role\)/)
      expect(src).not.toMatch(/>\s*Council read\s*</)
    }
  })
})
