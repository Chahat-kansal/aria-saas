import { describe, it, expect } from 'vitest'
import { dedupeRecs, reconcilePriority, scrubInternalTokens, shapeBriefingRecs, setupCoachRecs, setupCoachBriefing } from './briefing-recs'
import { deriveLifecycle } from './business-lifecycle'

// BRAIN-QUALITY-3 P3. The four cards the live Daily Brief produced on 19 Dec 2026 (paraphrased
// shape: same instruction four times, URGENT wording, mixed badges).
const LIVE = [
  { priority: 'low' as const, title: 'URGENT: Verify whether the shop was open today', description: 'Verify whether the shop was physically open today, staff were present, and whether any sales happened off-POS.' },
  { priority: 'low' as const, title: 'IMMEDIATE: confirm shop open and staff present', description: 'Immediately confirm the shop was open, staff were present and no off-POS sales occurred.' },
  { priority: 'medium' as const, title: 'Verify shop open, staff, off-POS sales', description: 'A Saturday with zero revenue — verify the shop was open, staff present and off-POS sales.' },
  { priority: 'low' as const, title: 'Check known_unknowns before acting', description: 'Check whether the shop was open and staff were present (known_unknowns) before acting.' },
]

describe('shapeBriefingRecs — the live four cards', () => {
  const out = shapeBriefingRecs(LIVE)
  it('collapses near-identical cards to one', () => {
    expect(out.length).toBe(1)
  })
  it('the survivor is badged high because its own words say URGENT', () => {
    expect(out[0].priority).toBe('high')
    expect(out[0].title).toBe('Verify whether the shop was open today')
  })
  it('no internal tokens survive', () => {
    for (const r of out) expect(r.title + r.description).not.toMatch(/known_unknowns|_/)
  })
})

describe('pieces', () => {
  it('distinct recommendations are both kept', () => {
    const r = dedupeRecs([
      { priority: 'medium' as const, title: 'Reorder oat milk', description: 'Oat milk is below its reorder level.' },
      { priority: 'medium' as const, title: 'Reply to the 2-star review', description: 'A customer left a 2-star review yesterday.' },
    ])
    expect(r.length).toBe(2)
  })
  it('a calm card keeps its badge', () => {
    expect(reconcilePriority({ priority: 'low', title: 'Consider a loyalty offer', description: 'Regulars may like it.' }).priority).toBe('low')
  })
  it('paths and URLs are not mangled', () => {
    expect(scrubInternalTokens('open /pos/sale_keys or https://x.io/a_b')).toBe('open /pos/sale_keys or https://x.io/a_b')
    expect(scrubInternalTokens('pos_health is fine')).toBe('till health is fine')
  })
})

describe('setup coach', () => {
  const lc = deriveLifecycle({
    completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false,
    product_count: 0, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false,
    sales_history_imported: false, google_connected: false, business_created_at: '2026-12-13T02:00:00Z',
  }, 'Australia/Melbourne', new Date('2026-12-19T07:45:00Z'))
  it('one card per missing step, first one high, real pages', () => {
    const recs = setupCoachRecs(lc.next_steps)
    // FIX-ROUND-4A P7 had six steps ('Set your trading hours' hidden — no page could set hours).
    // FIX-ROUND-5 P1 — the Settings hours editor shipped, so the step is back: seven cards.
    expect(recs.map(r => r.priority)).toEqual(['high', 'medium', 'medium', 'low', 'low', 'low', 'low'])
    expect(recs[0]).toMatchObject({ title: 'Add your products', href: '/pos/products', label: 'Start here' })
  })
  it('the brief never asks whether the shop was open', () => {
    const b = setupCoachBriefing('My Business', lc.next_steps, lc.days_since_created)
    expect(b).toBe("My Business hasn't recorded a sale in Aria yet (you opened your account 6 days ago), so there's no trading to review — a $0 day is expected right now. Next: add your products. After that, 6 more setup steps will get Aria reading your sales, stock and staff.")
    expect(b).not.toMatch(/open today|was the shop/i)
  })
})
