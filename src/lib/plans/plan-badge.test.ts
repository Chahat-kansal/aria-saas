// FIX-ROUND-3A Phase 6 — sidebar plan badge never claims "All features unlocked" when it isn't true.
process.env.TZ = 'UTC'
import { describe, it, expect } from 'vitest'
import { planBadge, planLabel } from './plan-badge'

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
    expect(planBadge({ plan: 'pro', subscription_status: 'active', stripe_subscription_id: 'sub_1' })).toEqual({ title: 'Pro plan', sub: 'All features unlocked' }) // FIX-ROUND-4A P5: title is planLabel() (effective plan, capitalised) — was the raw column
  })
})

// FIX-ROUND-4A P5 (phone audit 3, row 61) — one label everywhere. Live: "My Business" is
// plan='starter', subscription_status='trial', trial_ends_at 27 Dec → sidebar "Pro trial", but
// Settings › Businesses / Profile / AI usage printed "Starter".
describe('planLabel — the one plan label every surface prints', () => {
  it('the audited business reads "Pro trial", same as the sidebar badge title', () => {
    const b = { plan: 'starter', subscription_status: 'trial', trial_ends_at: FUTURE }
    expect(planLabel(b)).toBe('Pro trial')
    expect(planLabel(b)).toBe(planBadge(b).title)
  })
  it('expired trial without a subscription → Starter (what the gates enforce), even on a growth signup', () => {
    expect(planLabel({ plan: 'growth', subscription_status: 'trial', trial_ends_at: PAST })).toBe('Starter')
  })
  it('paid growth → Growth; admin override wins', () => {
    expect(planLabel({ plan: 'growth', subscription_status: 'active', stripe_subscription_id: 'sub_1' })).toBe('Growth')
    expect(planLabel({ plan: 'pro', plan_override_by: 'admin', subscription_status: 'trial', trial_ends_at: FUTURE })).toBe('Pro')
  })
  it.each([
    'src/app/dashboard/settings/businesses/page.tsx',
    'src/app/profile/page.tsx',
    'src/app/businesses/page.tsx',
    'src/app/dashboard/settings/ai-usage/page.tsx',
  ])('%s prints planLabel()', async f => {
    const { readFileSync } = await import('node:fs')
    expect(readFileSync(f, 'utf8')).toMatch(/planLabel\((biz|b|business)\)/)
  })
})
