import { describe, it, expect } from 'vitest'
import { centsAxisTick, nonZeroDays } from './usage-chart'

describe('centsAxisTick (FIX-MOBILE-2 — y-axis read $1, $0, $0, $0, $0 for a 46c day)', () => {
  it('shows cents when the chart tops out under $10', () => {
    const ticks = [0, 15, 30, 45, 60].map(v => centsAxisTick(v, 46))
    expect(ticks).toEqual(['$0.00', '$0.15', '$0.30', '$0.45', '$0.60'])
    expect(new Set(ticks).size).toBe(ticks.length)
  })
  it('uses whole dollars for a large chart', () => {
    expect(centsAxisTick(2500, 3000)).toBe('$25')
  })
  it('never prints NaN', () => {
    expect(centsAxisTick(Number.NaN, 10)).toBe('$0.00')
  })
})

describe('nonZeroDays', () => {
  it('keeps only days with spend', () => {
    expect(nonZeroDays([{ date: '12-15', cents: 4 }, { date: '12-16', cents: 0 }, { date: '12-19', cents: 46 }]).map(d => d.date)).toEqual(['12-15', '12-19'])
  })
})
