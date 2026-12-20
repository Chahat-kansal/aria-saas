import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

// FIX-ROUND-4B Phase 7 — phone audit T10: Social's empty state said 'Click "Generate new"' while that
// button is disabled until a channel is connected. Text must match state. Sibling sweep found Social's
// reel empty state naming a "Create New Reel" button that does not exist (it is "Open Reel Studio →").
// MUTATION CHECK: restore the unconditional 'Click "Generate new"' line → red.

const social = readFileSync(path.join(__dirname, '../../app/dashboard/social/page.tsx'), 'utf8')

describe('Social empty states tell the truth about the buttons', () => {
  it('the generate hint depends on whether a channel is connected', () => {
    const i = social.indexOf('>No suggestions yet<')
    const block = social.slice(i, i + 700)
    expect(block).toContain('connectedPlatforms.length === 0')
    expect(block).toContain('to unlock "Generate new"')
  })
  it('the Generate button is disabled with no channel (the state the hint describes)', () => {
    expect(social).toContain('disabled={generating || !bid || connectedPlatforms.length === 0}')
  })
  it('the reel empty state names the button that exists', () => {
    expect(social).not.toContain('Click "Create New Reel"')
    expect(social).toContain('Open Reel Studio →')
  })
})
