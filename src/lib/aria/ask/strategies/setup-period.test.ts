import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setupPeriodAsked, setupPeriodAnswer, setupCoachAnswer, setupCoachProvenance } from './answer-council'
import { buildSetupSteps, type LifecycleCounts } from '@/lib/aria/business-lifecycle'

// FIX-ROUND-4A P4 (phone audit 3, T6). Unit half of the eval tasks setup.* — the wiring is pinned below.
const COUNTS: LifecycleCounts = { completed_sales_total: 0, first_sale_at: null, trading_days: 0, trading_days_is_lower_bound: false, product_count: 0, staff_count: 0, hours_count: 0, weekly_target_set: false, pos_connected: false, sales_history_imported: false, google_connected: false, business_created_at: '2026-12-13T04:40:02Z' }

describe('setupPeriodAsked', () => {
  it.each([
    ['How did I go this week?', 'this week'],
    ['how did we do last month', 'last month'],
    ['How has my week been?', 'this week'],
    ["How's my month?", 'this month'],
    ['How did I go over the fortnight?', 'the last fortnight'],
  ])('%s → %s', (q, p) => expect(setupPeriodAsked(q)).toBe(p))
  it.each(['What should I set up first?', 'How do I add my products?', 'How did I go today?'])('%s → null', q => expect(setupPeriodAsked(q)).toBeNull())
})

describe('setupPeriodAnswer — the week first, then ONE step', () => {
  const steps = buildSetupSteps(COUNTS)
  const a = setupPeriodAnswer('this week', steps, 7)
  it('differs from the Q1 checklist answer', () => {
    expect(a).not.toBe(setupCoachAnswer('My Business', steps.filter(s => !s.done), 7).response)
    expect(a.split('\n').filter(l => /^\d+\. /.test(l))).toHaveLength(0)
  })
  it('one line about the week with real counts, one next step', () => {
    expect(a.split('\n')[0]).toBe('**This week:** $0 in takings — no completed sale has been recorded in Aria yet since your account opened 7 days ago. Setup: 0 of 7 steps done.') // FIX-ROUND-5 P1 — trading-hours step offered again (editor shipped)
    expect((a.match(/\]\(\//g) ?? []).length).toBe(1)
  })
  it('the $0 carries the lifecycle receipt', () => {
    expect(setupCoachProvenance({ stage: 'setup', completed_sales_total: 0, counts_read_at: '2026-12-20T03:28:00Z' }, a)).not.toBeNull()
  })
  it('all steps done → no step, no invented history', () => {
    const done = buildSetupSteps({ ...COUNTS, product_count: 1, sales_history_imported: true, pos_connected: true, staff_count: 1, weekly_target_set: true, hours_count: 7 }).map(s => ({ ...s, done: true }))
    expect(setupPeriodAnswer('this week', done, 7)).toContain('7 of 7 steps done') // FIX-ROUND-5 P1 — 7 steps
  })
  it('the council lane uses it for period questions', () => {
    const src = readFileSync(join(process.cwd(), 'src/lib/aria/ask/strategies/answer-council.ts'), 'utf8')
    expect(src).toContain('setupPeriodAnswer(period, lc.setup_steps, lc.days_since_created)')
  })
})
