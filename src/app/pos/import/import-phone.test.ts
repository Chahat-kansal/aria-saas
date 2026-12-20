import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

// FIX-ROUND-4B Phase 6 — phone audit T9: /pos/import's three method cards were squeezed into three
// narrow columns at 500px, and the buttons were off-palette blue.
// MUTATION CHECKS: drop `m-stack` from the option grid → red; restore violet:'#006AFF' → red.

const page = readFileSync(path.join(__dirname, 'page.tsx'), 'utf8')

describe('/pos/import on a phone', () => {
  it('the three method cards stack', () => {
    expect(page).toContain(`<div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr'`)
  })
  it('no off-palette blue / violet left', () => {
    for (const c of ['#006AFF', '#0060B0', '#0099CC', 'rgba(139,92,246', 'rgba(0,229,255']) expect(page).not.toContain(c)
    expect(page).toContain("violet:'#2D5240', sage:'#7FB897'")
  })
})
