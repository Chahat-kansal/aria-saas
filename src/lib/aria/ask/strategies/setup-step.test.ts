import { describe, it, expect } from 'vitest'
import { buildSetupSteps } from '@/lib/aria/business-lifecycle'
import { setupStepAsked, setupStepAnswer } from './answer-council'

/** ASK-QUALITY-2 P7 — "How do I <setup step>?" maps to that step and is answered with its real page. */
const COUNTS = {
  completed_sales_total: 0, trading_days: 0, trading_days_is_lower_bound: false, product_count: 0,
  sales_history_imported: false, pos_connected: false, staff_count: 0, weekly_target_set: false, hours_count: 0,
} as never

describe('setupStepAsked', () => {
  it('maps how-to questions to the setup step they name', () => {
    expect(setupStepAsked('How do I add my products?')).toBe('add_products')
    expect(setupStepAsked('how can I import my past sales')).toBe('import_history')
    expect(setupStepAsked('How do I connect Square?')).toBe('connect_pos')
    expect(setupStepAsked('where do I add my staff')).toBe('add_staff')
    expect(setupStepAsked('how do I set my trading hours?')).toBe('set_hours')
  })
  it('an imperative, or a question about something else, is not a setup-step how-to', () => {
    expect(setupStepAsked('add 5 products to the menu')).toBeNull()
    expect(setupStepAsked('How do I boil an egg?')).toBeNull()
  })
})

describe('setupStepAnswer', () => {
  const steps = buildSetupSteps(COUNTS)
  const add = steps.find(s => s.key === 'add_products')!
  it("answers with the step's own label and real page", () => {
    const a = setupStepAnswer(add, steps.filter(s => !s.done))
    expect(a).toContain('[Add your products](/pos/products)')
    expect(a).not.toMatch(/Not a Supported Action|Choose how to proceed/i)
    // the next two steps, never the same one twice
    expect(a.match(/\/pos\/products/g)).toHaveLength(1)
  })
  // FIX-ROUND-3A P5 — phone audit 2 N9: the answer said WHERE, not HOW.
  it('add_products says HOW, in the labels the pages show', () => {
    const a = setupStepAnswer(add, steps.filter(s => !s.done))
    expect(a).toMatch(/\+ Add Product/)
    expect(a).toMatch(/Import CSV/)
    expect(a).toContain('(/pos/import/scan)')
  })
  it('says so when the step is already done', () => {
    expect(setupStepAnswer({ ...add, done: true }, [])).toMatch(/already done/)
  })
})
