import { describe, it, expect } from 'vitest'
import { forecastHasData, anomaliesEmptyMessage } from './honesty'

describe('Finance honesty — FIX-HONESTY-1', () => {
  it('an all-zero forecast has no data (the live "LOW RISK" on $0)', () => {
    expect(forecastHasData({ predicted_pos_revenue: 0, predicted_payroll: 0, predicted_supplier_payments: 0, predicted_rent_utilities: 0, predicted_other_fixed: 0 })).toBe(false)
  })
  it('any real input means the risk verdict stands', () => {
    expect(forecastHasData({ predicted_pos_revenue: 0, predicted_payroll: 120, predicted_supplier_payments: 0, predicted_rent_utilities: 0 })).toBe(true)
    expect(forecastHasData({ predicted_pos_revenue: 850.5, predicted_payroll: 0, predicted_supplier_payments: 0, predicted_rent_utilities: 0 })).toBe(true)
  })
  it('"no anomalies ✓" only when there were expenses to check', () => {
    expect(anomaliesEmptyMessage(0)).not.toMatch(/✓|within their expected/)
    expect(anomaliesEmptyMessage(42)).toMatch(/within their expected ranges/)
  })
})
