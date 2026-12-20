import { describe, it, expect } from 'vitest'
import {
  evaluateGate, mayPrepare, compileRule, compileGrant, parseMoneyCents, gateActionFromRow, isGrantLive,
  type StandingRule, type ApprovalGrant, type GateContext,
} from './policy'

const NOW = new Date('2026-12-21T02:00:00Z') // Monday 1pm Melbourne
const ctx = (over: Partial<GateContext> = {}): GateContext => ({ now: NOW, venueWeekday: 1, usedCents: {}, usedCount: {}, ...over })
const rule = (over: Partial<StandingRule>): StandingRule => ({
  id: 'r1', effect: 'require_approval', domains: ['supply'], action_kinds: [], max_amount_cents: null, scope: {},
  status: 'active', confirmed_by: 'owner-1', valid_from: '2026-12-01T00:00:00Z', expires_at: null, ...over,
})
const grant = (over: Partial<ApprovalGrant>): ApprovalGrant => ({
  id: 'g1', label: 'Bidfood POs up to $200', domain: 'supply', action_kinds: ['purchase_order'], scope: {},
  per_action_cap_cents: 20_000, total_cap_cents: null, max_uses: null, granted_by: 'owner-1', stepup_verified_at: '2026-12-20T00:00:00Z',
  valid_from: '2026-12-20T00:00:00Z', expires_at: '2026-12-27T00:00:00Z', revoked_at: null, ...over,
})
const po = (amount: number | null, supplier = 'Bidfood') => ({ domain: 'supply', kinds: ['purchase_order'], amount_cents: amount, supplier_name: supplier })

describe('PARITY-12 P1 · the gate: deny → hold → grant → owner', () => {
  it('NO POLICY PERMITS NOTHING — an action with no rule and no grant waits for the owner', () => {
    expect(evaluateGate(po(5_000), [], [], ctx()).decision).toBe('needs_approval')
  })

  it('"always ask before reorders over $300": $412 is HELD, $120 is not held', () => {
    const r = rule({ max_amount_cents: 30_000 })
    expect(evaluateGate(po(41_200), [r], [], ctx()).decision).toBe('held_for_approval')
    expect(evaluateGate(po(12_000), [r], [], ctx()).decision).toBe('needs_approval')
  })

  it('an UNKNOWN amount still meets a thresholded hold rule (cannot prove it is under the line)', () => {
    expect(evaluateGate(po(null), [rule({ max_amount_cents: 30_000 })], [], ctx()).decision).toBe('held_for_approval')
  })

  it('a hold rule beats a grant — the grant cannot approve what the owner said to ask about', () => {
    const d = evaluateGate(po(15_000), [rule({ max_amount_cents: 10_000 })], [grant({})], ctx())
    expect(d.decision).toBe('held_for_approval')
  })

  it('deny beats everything', () => {
    const d = evaluateGate(po(1_000), [rule({ id: 'deny', effect: 'deny' }), rule({ id: 'hold' })], [grant({})], ctx())
    expect(d).toMatchObject({ decision: 'blocked', rule_id: 'deny' })
  })

  it('RULES NEVER EXECUTE WITHOUT THE OWNER — a PROPOSED (unconfirmed) rule does nothing', () => {
    expect(evaluateGate(po(1_000), [rule({ effect: 'deny', status: 'proposed', confirmed_by: null })], [], ctx()).decision).toBe('needs_approval')
    expect(evaluateGate(po(1_000), [rule({ effect: 'deny', status: 'active', confirmed_by: null })], [], ctx()).decision).toBe('needs_approval')
  })

  it('a paused or expired rule does nothing', () => {
    expect(evaluateGate(po(1_000), [rule({ effect: 'deny', status: 'paused' })], [], ctx()).decision).toBe('needs_approval')
    expect(evaluateGate(po(1_000), [rule({ effect: 'deny', expires_at: '2026-12-10T00:00:00Z' })], [], ctx()).decision).toBe('needs_approval')
  })

  it('an ALLOW rule never approves — it only lets Aria prepare', () => {
    const allow = rule({ effect: 'allow' })
    expect(evaluateGate(po(1_000), [allow], [], ctx()).decision).toBe('needs_approval')
    expect(mayPrepare(po(1_000), [allow], ctx())?.id).toBe('r1')
    expect(mayPrepare(po(1_000), [allow, rule({ id: 'd', effect: 'deny' })], ctx())).toBeNull()
  })

  it('weekday scope is read in the venue timezone', () => {
    const r = rule({ effect: 'deny', scope: { weekdays: [0] } })
    expect(evaluateGate(po(1_000), [r], [], ctx({ venueWeekday: 0 })).decision).toBe('blocked')
    expect(evaluateGate(po(1_000), [r], [], ctx({ venueWeekday: 1 })).decision).toBe('needs_approval')
  })
})

describe('PARITY-12 P1 · scoped approvals', () => {
  it('approves inside the cap, refuses over it, refuses an unpriced action', () => {
    expect(evaluateGate(po(19_900), [], [grant({})], ctx()).decision).toBe('approve_by_grant')
    expect(evaluateGate(po(20_100), [], [grant({})], ctx()).decision).toBe('needs_approval')
    expect(evaluateGate(po(null), [], [grant({})], ctx()).decision).toBe('needs_approval')
  })

  it('supplier scope: a Bidfood grant does not approve a PFD order', () => {
    const g = grant({ scope: { supplier_name: 'Bidfood' } })
    expect(evaluateGate(po(10_000, 'bidfood'), [], [g], ctx()).decision).toBe('approve_by_grant')
    expect(evaluateGate(po(10_000, 'PFD'), [], [g], ctx()).decision).toBe('needs_approval')
  })

  it('total cap and use count are honoured', () => {
    const g = grant({ total_cap_cents: 30_000, max_uses: 2 })
    expect(evaluateGate(po(15_000), [], [g], ctx({ usedCents: { g1: 20_000 }, usedCount: { g1: 1 } })).decision).toBe('needs_approval')
    expect(evaluateGate(po(5_000), [], [g], ctx({ usedCents: { g1: 20_000 }, usedCount: { g1: 2 } })).decision).toBe('needs_approval')
    expect(evaluateGate(po(5_000), [], [g], ctx({ usedCents: { g1: 20_000 }, usedCount: { g1: 1 } })).decision).toBe('approve_by_grant')
  })

  it('revoked, expired or not-yet-valid grants are no authority', () => {
    expect(evaluateGate(po(1_000), [], [grant({ revoked_at: '2026-12-21T00:00:00Z' })], ctx()).decision).toBe('needs_approval')
    expect(evaluateGate(po(1_000), [], [grant({ expires_at: '2026-12-21T01:00:00Z' })], ctx()).decision).toBe('needs_approval')
    expect(evaluateGate(po(1_000), [], [grant({ valid_from: '2026-12-22T00:00:00Z' })], ctx()).decision).toBe('needs_approval')
  })

  it('R1 — a MONEY grant without a step-up is not authority', () => {
    expect(isGrantLive(grant({ domain: 'money', stepup_verified_at: null }), NOW)).toBe(false)
    expect(isGrantLive(grant({ domain: 'money' }), NOW)).toBe(true)
  })
})

describe('PARITY-12 P1 · plain English → policy', () => {
  it('"Always ask before reorders over $300"', () => {
    expect(compileRule('Always ask before reorders over $300')).toMatchObject({ effect: 'require_approval', domains: ['supply'], max_amount_cents: 30_000 })
  })
  it('"Auto-prepare (never send) the weekly supplier order" is an ALLOW-to-prepare, not a deny', () => {
    expect(compileRule('Auto-prepare (never send) the weekly supplier order')).toMatchObject({ effect: 'allow', domains: ['supply'] })
  })
  it('"Never send campaigns on Sundays" is a weekday-scoped deny', () => {
    expect(compileRule('Never send campaigns on Sundays')).toMatchObject({ effect: 'deny', domains: ['growth'], scope: { weekdays: [0] } })
  })
  it('an unreadable sentence is null, never a guessed rule', () => {
    expect(compileRule('be nicer')).toBeNull()
    expect(compileRule('always ask me about the weather')).toBeNull()
  })
  it('"Approve Bidfood POs under $200, this week only" → a 7-day grant with a supplier scope', () => {
    expect(compileGrant('Approve Bidfood POs under $200, this week only')).toMatchObject({
      domain: 'supply', action_kinds: ['purchase_order'], per_action_cap_cents: 20_000, days: 7, scope: { supplier_name: 'Bidfood' },
    })
  })
  it('a grant with no cap is refused', () => {
    expect(compileGrant('Approve all Bidfood POs')).toBeNull()
  })
  it('money parsing', () => {
    expect(parseMoneyCents('$1,250.50')).toBe(125_050)
    expect(parseMoneyCents('$1.5k')).toBe(150_000)
    expect(parseMoneyCents('nothing')).toBeNull()
  })
  it('a row with the kind in action_type or agent_type is still recognised', () => {
    expect(gateActionFromRow({ domain: 'compliance', kind: null, action_type: 'bas_reminder', amount_cents: '1200' })).toMatchObject({ kinds: ['bas_reminder'], amount_cents: 1200 })
  })
})
