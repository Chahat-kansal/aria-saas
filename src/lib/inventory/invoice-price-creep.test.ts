import { describe, it, expect } from 'vitest'
import { assessPriceCreep, median } from './invoice-price-creep'

// MB2 P2 — 6% creep flagged, 1% inside the band not flagged. Mutation: compare against the MAX of
// history instead of the median (or drop the band) → the 6%/1% pair goes red.

describe('assessPriceCreep — MB2 P2', () => {
  it('6% above contract is flagged on the contract basis', () => {
    const r = assessPriceCreep({ unitPrice: 21.2, contractPrice: 20, history: [] })
    expect(r.flagged).toBe(true)
    expect(r.vsContractPct).toBe(6)
    expect(r.basis).toEqual(['contract'])
  })

  it('1% above contract is inside the band — not flagged', () => {
    const r = assessPriceCreep({ unitPrice: 20.2, contractPrice: 20, history: [] })
    expect(r.flagged).toBe(false)
    expect(r.vsContractPct).toBe(1)
  })

  it('6% above the 90-day median is flagged on history', () => {
    const r = assessPriceCreep({ unitPrice: 21.2, contractPrice: null, history: [20, 19, 20, 22, 20] })
    expect(r.median).toBe(20)
    expect(r.flagged).toBe(true)
    expect(r.basis).toEqual(['history'])
  })

  it('1% above the median is not flagged', () => {
    const r = assessPriceCreep({ unitPrice: 20.2, contractPrice: null, history: [20, 19, 20, 22, 20] })
    expect(r.flagged).toBe(false)
  })

  it('GROUNDING-TEETH: no contract and thin history → both references unknown, not 0%', () => {
    const r = assessPriceCreep({ unitPrice: 25, contractPrice: null, history: [20, 20] })
    expect(r.vsContractPct).toBeNull()
    expect(r.vsMedianPct).toBeNull()
    expect(r.flagged).toBe(false)
    expect(r.reason).toMatch(/no contract price on file/)
  })

  it('GROUNDING-TEETH: zero/blank prices in history are ignored, not counted as $0', () => {
    expect(median([0, 20, NaN, 20, 21])).toBe(20)
    expect(median([0, 0, 0])).toBeNull()
  })

  it('no price on the bill → unknown', () => {
    const r = assessPriceCreep({ unitPrice: null, contractPrice: 20, history: [20, 20, 20] })
    expect(r.flagged).toBe(false)
    expect(r.vsContractPct).toBeNull()
  })
})
