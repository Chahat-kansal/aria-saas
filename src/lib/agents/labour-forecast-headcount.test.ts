import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({}) } }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => ({ ok: true }) }))

// FIX-MONEY-1 P5 — required_staff_count is an INTEGER column; the agent wrote 1.5 / 2.5 and every
// batch failed (production: 0 rows). Proven live: json_populate_recordset(null::labour_demand_forecast,
// '[{"required_staff_count":1.5}]') → 22P02 invalid input syntax for type integer: "1.5".
// MUTATION CHECK: make requiredHeadcount return its input unchanged → this goes red.
describe('labour forecast headcount', () => {
  it('is always a whole, non-negative number of people, rounded up', async () => {
    const { requiredHeadcount } = await import('./labour-optimisation-agent')
    expect(requiredHeadcount(1.5)).toBe(2)
    expect(requiredHeadcount(2)).toBe(2)
    expect(requiredHeadcount(2.0000000001)).toBe(2) // float noise is not another person
    expect(requiredHeadcount(0.5)).toBe(1)
    expect(requiredHeadcount(0)).toBe(0)
    expect(requiredHeadcount(-1)).toBe(0)
    for (let x = 0; x <= 10; x += 0.5) expect(Number.isInteger(requiredHeadcount(x))).toBe(true)
  })
})
