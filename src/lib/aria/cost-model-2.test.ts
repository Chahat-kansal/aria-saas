import { describe, it, expect } from 'vitest'
import { computeCostCentsWithCache, isPricedModel } from './cost'

// MODEL-2 (19 Dec 2026) — rates read that day from platform.claude.com/docs/en/about-claude/pricing.
// Opus 5.5 $4 / $20, cache hit $0.20 · Sonnet 5.5 $2 / $10, cache hit $0.10 · Haiku 5.5 $0.10 / $0.50,
// cache hit $0.01, and over 100,000 prompt tokens $0.50 / $2.50, cache hit $0.05.

describe('MODEL-2 · the 5.5 models are priced, not free', () => {
  it('all three have a rate', () => {
    for (const id of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']) expect(isPricedModel(id)).toBe(true)
  })

  it('Opus 5.5: 1M in + 1M out = $24', () => {
    expect(computeCostCentsWithCache('claude-opus-5-5', 1_000_000, 1_000_000)).toBe(2400)
  })

  it('Opus 5.5 cache hits are $0.20/MTok — NOT the old flat 0.10 × input ($0.40)', () => {
    expect(computeCostCentsWithCache('claude-opus-5-5', 0, 0, 10_000_000, 0)).toBe(200)
  })

  it('Haiku 5.5 under 100k prompt tokens: base rate', () => {
    // 50k in + 10k out = 0.005 + 0.005 = $0.01
    expect(computeCostCentsWithCache('claude-haiku-5-5', 50_000, 10_000)).toBe(1)
  })

  it('Haiku 5.5 over 100k prompt tokens: the WHOLE request at the long-context rate', () => {
    // 2M in × $0.50 + 1M out × $2.50 = $3.50 (base rate would have been $0.70)
    expect(computeCostCentsWithCache('claude-haiku-5-5', 2_000_000, 1_000_000)).toBe(350)
  })

  it('the 100k threshold counts cache reads too (per the pricing page)', () => {
    // 1k fresh + 200k cache read → long tier: 1k × 0.50 + 200k × 0.05 = $0.0005 + $0.01 → 1 cent
    // At the base tier the same would be 1k × 0.10 + 200k × 0.01 = $0.0021 → 0 cents.
    expect(computeCostCentsWithCache('claude-haiku-5-5', 1_000, 0, 200_000, 0)).toBe(1)
  })

  it('Haiku 4.5 is unchanged (cache hit still 0.10 × input)', () => {
    expect(computeCostCentsWithCache('claude-haiku-4-5-20251001', 1_000_000, 1_000_000, 10_000_000, 0)).toBe(700)
  })
})
