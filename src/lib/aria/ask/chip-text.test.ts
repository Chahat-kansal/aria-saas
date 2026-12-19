import { describe, it, expect } from 'vitest'
import { tidyChip, shapeChips, stageChips, MAX_CHIP_CHARS } from './chip-text'
import { FALLBACK_SUGGESTIONS } from './suggestions'
import { deriveLifecycle } from '../business-lifecycle'

// BRAIN-QUALITY-3 P4 — the live chips (19 Dec 2026) and the rule that replaces them.
const LIVE_CHIP = "Why is my revenue $0.00 today and this entire week? Should I investigate if there's a technical issue with my POS system?"

describe('chip rule', () => {
  it('the live paragraph chip is rejected', () => {
    expect(tidyChip(LIVE_CHIP)).toBeNull()
  })
  it('internal tokens are rejected; quotes and markdown are tidied', () => {
    expect(tidyChip('What does known_unknowns mean?')).toBeNull()
    expect(tidyChip('  "**What sold best?**" ')).toBe('What sold best?')
  })
  it('a bad generated list is topped up from the fallback, max 4, deduped', () => {
    const out = shapeChips([LIVE_CHIP, 'What sold best?', 'what sold best?'], ['A?', 'B?', 'C?', 'D?'])
    expect(out).toEqual(['What sold best?', 'A?', 'B?', 'C?'])
  })
  it('every static chip fits', () => {
    for (const s of FALLBACK_SUGGESTIONS) expect(s.length).toBeLessThanOrEqual(MAX_CHIP_CHARS)
  })
})

describe('stage chips', () => {
  const base = {
    completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false,
    product_count: 0, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false,
    sales_history_imported: false, google_connected: false, business_created_at: '2026-12-13T02:00:00Z',
  }
  it('setup: the next steps as short questions, never about revenue', () => {
    const c = stageChips(deriveLifecycle(base, 'Australia/Melbourne'))
    expect(c).toEqual(['What should I set up first?', 'How do I add my products?', 'Can I import my past sales?', 'Can you connect to my Square or Shopify?'])
    for (const s of c) expect(tidyChip(s)).toBe(s)
  })
  it('early: about the little history there is', () => {
    const c = stageChips(deriveLifecycle({ ...base, completed_sales_total: 3, trading_days: 1, product_count: 2 }, 'Australia/Melbourne'))
    expect(c[0]).toBe('What have I sold so far?')
    for (const s of c) expect(tidyChip(s)).toBe(s)
  })
  it('trading: no stage chips (the model generates them)', () => {
    expect(stageChips(deriveLifecycle({ ...base, completed_sales_total: 500, trading_days: 60, product_count: 9 }, 'Australia/Melbourne'))).toEqual([])
  })
})
