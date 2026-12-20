// FIX-ROUND-3A Phase 1 — slow-day promo ideas only from what exists; never a predicted uplift.
process.env.TZ = 'UTC'
import { describe, it, expect } from 'vitest'
import { filterSlowDayIdeas, allowedChannels, capabilityFacts, type SlowDayCapabilities } from './slow-day-offers'

const EMPTY: SlowDayCapabilities = { loyalty: false, smsAudience: 0, emailAudience: 0, products: 0 }
const idea = (o: Record<string, unknown>) => ({ title: 'Tuesday treat', description: 'Run it at the counter', discount: '10% off', channel: 'instore', message_template: 'Tuesday deal', ...o })

describe('filterSlowDayIdeas', () => {
  it('drops a loyalty offer when there is no loyalty programme (audit N2 "Double points")', () => {
    expect(filterSlowDayIdeas([idea({ title: 'Double points Tuesday' })], EMPTY)).toEqual([])
  })
  it('keeps a loyalty offer when loyalty is running', () => {
    expect(filterSlowDayIdeas([idea({ title: 'Double points Tuesday' })], { ...EMPTY, loyalty: true })).toHaveLength(1)
  })
  it('drops SMS/email ideas with nobody consented to receive them', () => {
    expect(filterSlowDayIdeas([idea({ channel: 'sms' }), idea({ channel: 'email' })], EMPTY)).toEqual([])
    expect(filterSlowDayIdeas([idea({ channel: 'sms' })], { ...EMPTY, smsAudience: 3 })).toHaveLength(1)
  })
  it('never passes estimated_uplift through, and drops text that predicts an uplift', () => {
    const out = filterSlowDayIdeas([idea({ estimated_uplift: '25-35% more revenue' }), idea({ description: 'Expect +20–30% more revenue' })], EMPTY)
    expect(out).toHaveLength(1)
    expect('estimated_uplift' in out[0]).toBe(false)
  })
  it('non-array model output → []', () => {
    expect(filterSlowDayIdeas(null, EMPTY)).toEqual([])
  })
})

describe('capabilityFacts', () => {
  it('states the missing loyalty programme and unknown uplift as facts', () => {
    const f = capabilityFacts(EMPTY)
    expect(f).toMatch(/Loyalty programme: none/)
    expect(f).toMatch(/unknown/)
    expect(allowedChannels(EMPTY)).toEqual(['instore', 'social'])
  })
})
