import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { blockInk, blockInkTier } from './block-ink'

describe('blockInk (ASK-MOBILE-3 A)', () => {
  it('falls back to the exact original white literal so dark hosts are unchanged', () => {
    expect(blockInk(0.88)).toBe('var(--blk-ink-hi, rgba(255,255,255,0.88))')
    expect(blockInk(0.38)).toBe('var(--blk-ink-lo, rgba(255,255,255,0.38))')
  })
  it('maps alpha to three emphasis tiers a light host can define', () => {
    expect(blockInkTier(0.95)).toBe('hi')
    expect(blockInkTier(0.75)).toBe('hi')
    expect(blockInkTier(0.6)).toBe('mid')
    expect(blockInkTier(0.45)).toBe('mid')
    expect(blockInkTier(0.3)).toBe('lo')
  })
  it('always routes through a custom property (a bare literal is invisible on .ax-surface)', () => {
    for (const a of [0.22, 0.38, 0.6, 0.88, 0.95]) expect(blockInk(a).startsWith('var(--blk-ink-')).toBe(true)
  })
})

describe('wiring (ASK-MOBILE-3 A)', () => {
  const css = readFileSync('src/styles/ask-aria-transition.css', 'utf8')
  const tsx = readFileSync('src/components/dashboard/BlockRenderer.tsx', 'utf8')
  it('the light Ask Aria surface defines all three ink tiers', () => {
    const rule = css.match(/\.ax-surface\{--blk-ink[^}]*\}/)?.[0] ?? ''
    for (const t of ['hi', 'mid', 'lo']) expect(rule).toContain(`--blk-ink-${t}:`)
  })
  it('BlockRenderer carries no bare white text literal', () => {
    expect(tsx).not.toMatch(/color: 'rgba\(255,255,255/)
    expect(tsx).toContain("from '@/lib/aria/block-ink'")
  })
})
