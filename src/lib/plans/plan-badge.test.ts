// FIX-ROUND-3A Phase 6 — sidebar plan badge never claims "All features unlocked" when it isn't true.
process.env.TZ = 'UTC'
import { describe, it, expect } from 'vitest'
import { planBadge } from './plan-badge'

const FUTURE = new Date(Date.now() + 7 * 86400000).toISOString()
const PAST = new Date(Date.now() - 7 * 86400000).toISOString()

describe('planBadge', () => {
  it('starter on an active trial → "Pro trial", unlocked until the end date (not "starter plan · All features unlocked")', () => {
    const b = planBadge({ plan: 'starter', subscription_status: 'trial', trial_ends_at: FUTURE })
    expect(b.title).toBe('Pro trial')
    expect(b.sub).toMatch(/^All features unlocked until \d{1,2} [A-Z][a-z]{2}$/)
  })
  it('starter after the trial ended → not unlocked', () => {
    expect(planBadge({ plan: 'starter', subscription_status: 'trial', trial_ends_at: PAST }).sub).toBe('Upgrade to unlock more')
  })
  it('paid starter → not unlocked', () => {
    expect(planBadge({ plan: 'starter', subscription_status: 'active', stripe_subscription_id: 'sub_1' }).sub).toBe('Upgrade to unlock more')
  })
  it('paid pro → unlocked', () => {
    expect(planBadge({ plan: 'pro', subscription_status: 'active', stripe_subscription_id: 'sub_1' })).toEqual({ title: 'pro plan', sub: 'All features unlocked' })
  })
})
