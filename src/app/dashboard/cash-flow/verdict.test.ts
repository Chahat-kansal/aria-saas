import { describe, it, expect } from 'vitest'
import { cashVerdict } from './verdict'

describe('cashVerdict — FIX-HONESTY-1: no sales is never "healthy"', () => {
  it('zero completed sales → no_data (the live bug said "healthy")', () => {
    const v = cashVerdict({ salesCount: 0, runwayDays: null, usingManualExpenses: false, horizon: 30 })
    expect(v.kind).toBe('no_data')
  })
  it('not loaded yet → loading, not a verdict', () => {
    expect(cashVerdict({ salesCount: null, runwayDays: null, usingManualExpenses: false, horizon: 30 }).kind).toBe('loading')
  })
  it('with sales and an estimated-cost forecast, the verdict says it is an estimate and never "healthy"', () => {
    const v = cashVerdict({ salesCount: 12, runwayDays: null, usingManualExpenses: false, horizon: 14 })
    expect(v.kind).toBe('text')
    if (v.kind === 'text') {
      expect(v.text).toMatch(/estimated costs/)
      expect(v.text).toMatch(/14 days/)
      expect(v.text).not.toMatch(/healthy/i)
    }
  })
  it('a short runway still warns', () => {
    const v = cashVerdict({ salesCount: 5, runwayDays: 12, usingManualExpenses: true, horizon: 30 })
    expect(v).toEqual({ kind: 'text', tone: 'red', text: '⚠ At current burn rate, you may need to top up in 12 days.' })
  })
})
