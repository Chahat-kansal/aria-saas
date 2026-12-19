import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { costKind, summariseMonthUsage, usageCaveat, type MonthUsageRow } from './ai-usage-month'

// FIX-SAFETY-1 PHASE 5 — the ai-usage page's top half: unknown cost is unknown, sub-cent is not free,
// and the amounts are US$, not A$.

const NOW = new Date('2026-12-20T03:00:00Z')
const label = (k: string | null) => k ?? 'other'
const row = (over: Partial<MonthUsageRow>): MonthUsageRow => ({
  agent_key: 'ask_aria', cost_usd_cents: 5, input_tokens: 100, output_tokens: 50, created_at: '2026-12-19T01:00:00Z', ...over,
})

describe('costKind', () => {
  it('NULL is unknown, 0¢ with tokens is sub-cent, anything else is known', () => {
    expect(costKind(row({ cost_usd_cents: null }))).toBe('unknown')
    expect(costKind(row({ cost_usd_cents: 0 }))).toBe('sub_cent')
    expect(costKind(row({ cost_usd_cents: 0, input_tokens: 0, output_tokens: 0 }))).toBe('known')
    expect(costKind(row({ cost_usd_cents: 3 }))).toBe('known')
  })
})

describe('summariseMonthUsage', () => {
  const rows = [
    row({ cost_usd_cents: 5 }),
    row({ cost_usd_cents: null }),
    row({ cost_usd_cents: 0 }),
    row({ agent_key: 'council', cost_usd_cents: null }),
    row({ agent_key: 'ask_aria', cost_usd_cents: 7, created_at: '2026-11-25T01:00:00Z' }), // last month, inside 30 days
  ]
  const v = summariseMonthUsage(rows, NOW, label)

  it('labels the currency USD', () => expect(v.currency).toBe('USD'))

  it('keeps unknown and sub-cent calls instead of dropping them, and never sums NULL as 0-and-forget', () => {
    expect(v.unknown_cost_calls_this_month).toBe(2)
    expect(v.sub_cent_calls_this_month).toBe(1)
    expect(v.unknown_cost_calls_30d).toBe(2)
    const ask = v.by_feature.find(f => f.feature === 'ask_aria')!
    expect(ask).toEqual({ feature: 'ask_aria', cents: 5, unknown_calls: 1, sub_cent_calls: 1 })
    const council = v.by_feature.find(f => f.feature === 'council')!
    expect(council).toEqual({ feature: 'council', cents: 0, unknown_calls: 1, sub_cent_calls: 0 })
  })

  it('the 30-day chart carries known cents and the unknown count per day', () => {
    const d = v.daily.find(x => x.date === '12-19')!
    expect(d).toEqual({ date: '12-19', cents: 5, unknown_calls: 2, sub_cent_calls: 1 })
    expect(v.daily.find(x => x.date === '11-25')!.cents).toBe(7)
    expect(v.daily).toHaveLength(30)
  })
})

describe('usageCaveat', () => {
  it('says what a US-cent figure leaves out', () => {
    expect(usageCaveat(0, 0)).toBeNull()
    expect(usageCaveat(2, 1)).toBe('+ 2 calls with unknown cost · 1 call under 1¢ each, recorded as 0¢')
  })
})

describe('source rails', () => {
  const ROOT = join(__dirname, '..', '..', '..')
  it('the ai-usage route no longer drops unknown / sub-cent calls', () => {
    const src = readFileSync(join(ROOT, 'src/app/api/dashboard/ai-usage/route.ts'), 'utf8')
    expect(src).not.toMatch(/\.gt\(\s*'cost_usd_cents'\s*,\s*0\s*\)/)
  })
  it('the ai-usage page does not label US cents as A$', () => {
    const src = readFileSync(join(ROOT, 'src/app/dashboard/settings/ai-usage/page.tsx'), 'utf8')
    expect(src).not.toMatch(/'A\$'\s*\+/)
  })
  it('/api/aria/usage has no hard-coded exchange rate and does not sum a missing cost as 0', () => {
    const src = readFileSync(join(ROOT, 'src/app/api/aria/usage/route.ts'), 'utf8')
    expect(src).not.toMatch(/\*\s*1\.55/)
    expect(src).not.toMatch(/Number\(c\.cost_usd_cents\)\s*\|\|\s*0/)
  })
})
