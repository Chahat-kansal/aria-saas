import { describe, it, expect } from 'vitest'
import { summariseMoneyFound, renderMoneyFound, moneyFoundSince, findRegulars, renderRegulars, venueYmd } from './runners-ledger'
import { naturalSkillSlug, isSkillInvocation } from './invoke'
import { findJobSkill } from './registry'

const TZ = 'Australia/Melbourne'

describe('OTHER-AI-45 P1 — Money found (/saved)', () => {
  const outcomes = [
    { category: 'sales', recommendation_detail: 'Run a Tuesday promo: details', baseline_metric_cents: 360000, outcome_30d_cents: 340000, outcome_verdict: 'backfired', outcome_checked_at: '2026-12-10T01:00:00Z' },
    { category: 'inventory', recommendation_detail: 'Reorder oat milk', baseline_metric_cents: 100000, outcome_30d_cents: 120000, outcome_verdict: 'worked', outcome_checked_at: '2026-12-12T01:00:00Z' },
    { category: 'customers', recommendation_detail: 'Win back lapsed', baseline_metric_cents: 40, outcome_30d_cents: 45, outcome_verdict: 'worked', outcome_checked_at: '2026-12-12T01:00:00Z' },
    { category: 'sales', recommendation_detail: 'Old one', baseline_metric_cents: 1, outcome_30d_cents: 2, outcome_verdict: 'worked', outcome_checked_at: '2026-11-02T01:00:00Z' },
  ]
  const edits = [
    { created_at: '2026-12-05T02:00:00Z', before_cents: 420000, after_cents: 395000, week_start: '2026-12-08' },
    { created_at: '2026-12-15T02:00:00Z', before_cents: null, after_cents: 300000, week_start: '2026-12-15' },
  ]

  it('never credits Aria with a "saved" figure — it is unknown without a holdout', () => {
    const m = summariseMoneyFound(outcomes, 3, edits, '2026-12-01', TZ)
    expect(m.saved_attributable).toBeNull()
    expect(renderMoneyFound(m)).toMatch(/Saved by Aria: unknown/)
  })
  it('counts only dollar-metric outcomes checked in the window (head-count and older ones excluded)', () => {
    const m = summariseMoneyFound(outcomes, 0, [], '2026-12-01', TZ)
    expect(m.checked.map(c => c.verdict)).toEqual(['backfired', 'worked'])
    expect(m.checked[0].change).toBe(-200)
  })
  it('sums priced roster edits; an unpriced edit is unknown, never zero', () => {
    const m = summariseMoneyFound([], 0, edits, '2026-12-01', TZ)
    expect(m.roster).toEqual({ edits: 2, known: 1, change: -250, unknown: 1 })
    expect(renderMoneyFound(m)).toMatch(/planned wages −\$250\.00/)
  })
  it('does not add the overlapping takings deltas together', () => {
    const text = renderMoneyFound(summariseMoneyFound(outcomes, 0, [], '2026-12-01', TZ))
    expect(text).toMatch(/not added together/)
    expect(text).not.toMatch(/total/i)
  })
  it('window: this month by default, all time on "ever"', () => {
    expect(moneyFoundSince('how much has Aria saved me', '2026-12-21')).toBe('2026-12-01')
    expect(moneyFoundSince('what has Aria saved me ever', '2026-12-21')).toBe('2000-01-01')
    expect(moneyFoundSince('money found this week', '2026-12-21')).toBe('2026-12-21') // Monday
  })
})

describe('OTHER-AI-45 P1 — walk-in regulars (/regulars)', () => {
  // Fridays in Melbourne: 4, 11, 18 Dec 2026. 9am AEDT = 22:00Z the day before.
  const sales = [
    { id: 's1', customer_id: 'c1', created_at: '2026-12-03T22:00:00Z' },
    { id: 's2', customer_id: 'c1', created_at: '2026-12-10T22:00:00Z' },
    { id: 's3', customer_id: 'c1', created_at: '2026-12-17T22:00:00Z' },
    { id: 's4', customer_id: 'c2', created_at: '2026-11-19T22:00:00Z' },
    { id: 's5', customer_id: 'c2', created_at: '2026-11-26T22:00:00Z' },
    { id: 's6', customer_id: 'c3', created_at: '2026-12-17T22:00:00Z' },
    { id: 's7', customer_id: 'c3', created_at: '2026-12-15T22:00:00Z' }, // a Wednesday
  ]
  const items = [
    { sale_id: 's1', product_name: 'Flat white', quantity: 1 }, { sale_id: 's2', product_name: 'Flat white', quantity: 1 },
    { sale_id: 's3', product_name: 'Banana bread', quantity: 1 }, { sale_id: 's4', product_name: 'Chai', quantity: 2 },
  ]
  const names = new Map([['c1', 'Jess'], ['c2', 'Tom'], ['c3', 'Ana']])

  it('venue calendar, not UTC: 22:00Z Thursday is Friday in Melbourne', () => {
    expect(venueYmd('2026-12-17T22:00:00Z', TZ)).toBe('2026-12-18')
  })
  it('finds people who came on ≥2 of this weekday, with their usual order and days since', () => {
    const r = findRegulars(sales, items, names, 5, '2026-12-25', TZ)
    expect(r.map(x => x.name)).toEqual(['Jess', 'Tom'])
    expect(r[0]).toMatchObject({ visits: 3, usual: 'Flat white', days_since: 7 })
    expect(r[1]).toMatchObject({ visits: 2, usual: 'Chai', days_since: 28 })
  })
  it('one Friday is not a regular (Ana came once on a Friday)', () => {
    expect(findRegulars(sales, items, names, 5, '2026-12-25', TZ).some(x => x.name === 'Ana')).toBe(false)
  })
  it('flags an overdue regular and names only — no contact fields exist in the output', () => {
    const text = renderRegulars(findRegulars(sales, items, names, 5, '2026-12-25', TZ), 5, 8, sales.length)
    expect(text).toMatch(/Tom.*overdue/)
    expect(text).not.toMatch(/@|\+61|04\d{2}/)
  })
})

describe('OTHER-AI-45 P1 — plain words reach the skills', () => {
  it.each([
    ['How much has Aria saved me this month?', 'saved'],
    ['Is Aria worth it?', 'saved'],
    ['Who usually comes in on Fridays?', 'regulars'],
    ['Pre-shift brief', 'regulars'],
  ])('%s → %s', (m, slug) => {
    expect(naturalSkillSlug(m)).toBe(slug)
    expect(isSkillInvocation(m)).toBe(true)
    expect(findJobSkill(slug)).not.toBeNull()
  })
  it.each(['Which regulars stopped coming in?', 'How much did I save on milk?', 'Who are my best customers?'])('control: %s is not a skill', m => {
    expect(naturalSkillSlug(m)).toBeNull()
  })
})
