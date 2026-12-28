import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { makeTestDb, type TestDb } from './test-db'

const h = vi.hoisted(() => ({ db: null as unknown as TestDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))

const { applyPolicyToPending, denyRuleFor, createGrant } = await import('./rules-store')

const B = 'biz-1'
const NOW = new Date('2026-12-21T02:00:00Z')
const recent = '2026-12-20T22:00:00Z'

function seed(extra: Record<string, Array<Record<string, unknown>>> = {}) {
  h.db = makeTestDb({
    businesses: [{ id: B, timezone: 'Australia/Melbourne' }],
    aria_standing_rules: [],
    aria_approval_grants: [],
    aria_approval_grant_uses: [],
    aria_rule_firings: [],
    aria_business_memory: [],
    aria_autopilot_actions: [
      { id: 'a-big', business_id: B, status: 'pending', domain: 'supply', kind: 'purchase_order', amount_cents: 41_200, action_data: { supplier_name: 'Bidfood' }, created_at: recent },
      { id: 'a-small', business_id: B, status: 'pending', domain: 'supply', kind: 'purchase_order', amount_cents: 12_000, action_data: { supplier_name: 'Bidfood' }, created_at: recent },
      { id: 'a-old', business_id: B, status: 'pending', domain: 'supply', kind: 'purchase_order', amount_cents: 100, action_data: {}, created_at: '2026-11-01T00:00:00Z' },
    ],
    ...extra,
  }, { aria_approval_grant_uses: [['autopilot_action_id']] })
}

const activeRule = (over: Record<string, unknown>) => ({
  id: 'r1', business_id: B, effect: 'require_approval', domains: ['supply'], action_kinds: [], max_amount_cents: 30_000, scope: {},
  status: 'active', confirmed_by: 'u1', valid_from: '2026-12-01T00:00:00Z', expires_at: null, memory_id: null, proposed_by: 'owner', fire_count: 0, ...over,
})
const liveGrant = (over: Record<string, unknown> = {}) => ({
  id: 'g1', business_id: B, label: 'POs up to $200', domain: 'supply', action_kinds: ['purchase_order'], scope: {}, per_action_cap_cents: 20_000,
  total_cap_cents: null, max_uses: null, granted_by: 'u1', stepup_verified_at: '2026-12-20T00:00:00Z', valid_from: '2026-12-20T00:00:00Z',
  expires_at: '2026-12-27T00:00:00Z', revoked_at: null, ...over,
})
const status = (id: string) => h.db.tables.aria_autopilot_actions.find(r => r.id === id)?.status

// listGrants() compares expires_at with the real clock, so the fixture grant (expires 27 Dec 2026) died on
// that date and took two tests with it. Pin Date only: the timers the fake DB awaits stay real.
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); seed() })
afterEach(() => { vi.useRealTimers() })

describe('PARITY-12 P1 · the sweep applies the owner\'s policy to WAITING decisions', () => {
  it('with no rules and no grants it changes nothing', async () => {
    const r = await applyPolicyToPending(B, NOW)
    expect(r).toMatchObject({ blocked: 0, held: 0, approved_by_grant: 0 })
    expect(h.db.log.filter(l => l.op !== 'select')).toEqual([])
  })

  it('a hold rule records a firing and leaves the decision WAITING; a grant approves the small one', async () => {
    h.db.tables.aria_standing_rules.push(activeRule({}))
    h.db.tables.aria_approval_grants.push(liveGrant())
    const r = await applyPolicyToPending(B, NOW)
    expect(r).toMatchObject({ held: 1, approved_by_grant: 1, blocked: 0 })
    expect(status('a-big')).toBe('pending')
    expect(status('a-small')).toBe('approved')
    expect(h.db.tables.aria_autopilot_actions.find(x => x.id === 'a-small')?.resolved_by).toBe('u1')
    expect(status('a-old')).toBe('pending') // outside the 7-day window: forward-only
    expect(h.db.tables.aria_approval_grant_uses).toHaveLength(1)
  })

  it('IDEMPOTENT — a second sweep spends nothing twice and records no duplicate firing', async () => {
    h.db.tables.aria_standing_rules.push(activeRule({}))
    h.db.tables.aria_approval_grants.push(liveGrant())
    await applyPolicyToPending(B, NOW)
    const r2 = await applyPolicyToPending(B, NOW)
    expect(r2).toMatchObject({ held: 0, approved_by_grant: 0 })
    expect(h.db.tables.aria_approval_grant_uses).toHaveLength(1)
    expect(h.db.tables.aria_rule_firings).toHaveLength(1)
  })

  it('a deny rule dismisses (soft) and records a firing', async () => {
    h.db.tables.aria_standing_rules.push(activeRule({ effect: 'deny', max_amount_cents: null }))
    const r = await applyPolicyToPending(B, NOW)
    expect(r.blocked).toBe(2)
    expect(status('a-big')).toBe('dismissed')
    expect(h.db.tables.aria_autopilot_actions).toHaveLength(3) // nothing deleted
  })

  it('a PROPOSED rule (Aria\'s, not confirmed) changes nothing', async () => {
    h.db.tables.aria_standing_rules.push(activeRule({ effect: 'deny', status: 'proposed', confirmed_by: null }))
    const r = await applyPolicyToPending(B, NOW)
    expect(r.blocked).toBe(0)
    expect(status('a-big')).toBe('pending')
  })
})

describe('PARITY-12 P1 · the executor chokepoint and grant creation', () => {
  it('denyRuleFor refuses a price change under a "never change prices" rule, and only that', async () => {
    h.db.tables.aria_standing_rules.push(activeRule({ effect: 'deny', domains: ['money'], action_kinds: ['bulk_price_update', 'price_change'], max_amount_cents: null }))
    expect(await denyRuleFor(B, 'bulk_price_update')).toMatchObject({ rule_id: 'r1' })
    expect(await denyRuleFor(B, 'adjust_stock')).toBeNull()
  })

  it('a money grant without a step-up is refused before any write', async () => {
    await expect(createGrant({ businessId: B, userId: 'u1', stepupVerifiedAt: null, compiled: { label: 'x', domain: 'money', action_kinds: ['pay_run'], per_action_cap_cents: 100, total_cap_cents: null, scope: {}, days: 7 } }))
      .rejects.toThrow('step_up_required')
    expect(h.db.tables.aria_approval_grants).toHaveLength(0)
  })
})
