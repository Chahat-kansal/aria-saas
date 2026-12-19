import { describe, it, expect } from 'vitest'
import { knownUnknownsFor, toLifecycleSignal, lifecycleClockFacts } from './health-signals'
import { deriveLifecycle } from './business-lifecycle'
import { venueClock, venueClockLine } from './venue-clock'

// BRAIN-QUALITY-3 P3 — what the brain is actually handed, for the live "My Business" case.
const NOW = new Date('2026-12-19T07:45:00Z')
const lc = deriveLifecycle({
  completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false,
  product_count: 0, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false,
  sales_history_imported: false, google_connected: false, business_created_at: '2026-12-13T02:00:00Z',
}, 'Australia/Melbourne', NOW)

describe('knownUnknownsFor', () => {
  it('setup: "was the shop open today" is not raised — the root of the four URGENT cards', () => {
    const u = knownUnknownsFor('setup')
    expect(u.join(' ')).not.toMatch(/physically open/)
    expect(u.join(' ')).toMatch(/outside Aria/)
  })
  it('trading/early/unknown: the full diagnostic list is unchanged', () => {
    for (const st of ['trading', 'early', null] as const) expect(knownUnknownsFor(st)[0]).toBe('Whether the shop was physically open today')
  })
})

describe('lifecycleClockFacts — the prompt lines', () => {
  const clock = venueClock('Australia/Melbourne', NOW)
  const text = lifecycleClockFacts({ business_lifecycle: toLifecycleSignal(lc), venue_clock: { ...clock, summary: venueClockLine(clock) } })
  it('states the stage and the ordered steps with real pages', () => {
    expect(text).toContain('BUSINESS_STAGE: setup')
    expect(text).toContain('1. Add your products (/pos/products)')
    expect(text).toContain('Ring up your first sale (/pos/terminal)')
  })
  it('states the venue clock with AEDT and a computed Christmas countdown', () => {
    expect(text).toContain('Saturday 2026-12-19')
    expect(text).toContain('AEDT')
    expect(text).toContain('Christmas Day is in 6 days')
  })
  it('the brain-facing signal carries no internal step keys', () => {
    expect(JSON.stringify(toLifecycleSignal(lc))).not.toMatch(/add_products|first_sale|set_weekly_target/)
  })
  it('an unavailable lifecycle adds no stage line (never guesses new or established)', () => {
    expect(lifecycleClockFacts({ business_lifecycle: { unavailable: true, reason: 'x' } })).toBe('')
  })
})
