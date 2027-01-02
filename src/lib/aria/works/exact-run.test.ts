import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
import { planPrint } from '@/lib/decisions/exact'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, ran: [] as unknown[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/aria/ask/action-executor', () => ({ executeAction: async (a: { payload: unknown }) => { h.ran.push(a.payload); return { ok: true, affected_count: 1, rollback_available: false } } }))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: async () => {} }))
const { approvePlan } = await import('./approve')
const { runPlan } = await import('./run')

// S5-2 — the plan that runs is the plan that was on the card.
const card = [{ index: 1, title: 'Count the oat milk', capability_id: 'adjust_stock', payload: { product_id: 'milk', adjust_type: 'set', quantity: 6 } }]
const rows = () => h.db.tables.aria_autopilot_actions
beforeEach(() => {
  h.ran = []
  h.db = schemaDb({
    aria_plans: [{ id: 'p', business_id: 'a', request: 'x', title: 'x', status: 'proposed', approved_at: null, created_at: '2027-01-01T00:00:00Z' }],
    aria_autopilot_actions: [{ id: 's1', business_id: 'a', plan_id: 'p', step_index: 1, title: 'Count the oat milk', status: 'pending', action_type: 'adjust_stock', requires_stepup: false, resolved_at: null, outcome_data: null, action_data: { quantity: 6, adjust_type: 'set', product_id: 'milk', gate: 'auto', capability: 'adjust_stock' } }],
  })
})
describe('a plan and its yes', () => {
  it('unchanged: it is approved from the card’s print, and runs once', async () => {
    expect((await approvePlan('p', 'a', 'o', planPrint(card))).ok).toBe(true)
    expect((await runPlan('p', 'a', 'o')).ok).toBe(true); expect(h.ran).toHaveLength(1); expect(rows()[0].status).toBe('executed')
  })
  it('changed before the yes: not approved', async () => {
    rows()[0].action_data = { ...(rows()[0].action_data as object), quantity: 60 }
    expect(await approvePlan('p', 'a', 'o', planPrint(card))).toEqual({ ok: false, reason: 'changed' }); expect(h.db.tables.aria_plans[0].status).toBe('proposed')
  })
  it('changed after the yes: that step is not done, says so, and still waits', async () => {
    await approvePlan('p', 'a', 'o', planPrint(card)); rows()[0].action_data = { ...(rows()[0].action_data as object), quantity: 60 }
    const r = await runPlan('p', 'a', 'o'); expect(h.ran).toEqual([])
    expect(r.ok && r.outcomes[0]).toMatchObject({ result: 'failed', note: expect.stringContaining('changed after you said yes') }); expect(rows()[0].status).toBe('pending')
  })
  it('if what was agreed to cannot be kept, the yes is taken back', async () => {
    h.db.fail['aria_autopilot_actions:update'] = 'down'
    expect((await approvePlan('p', 'a', 'o', planPrint(card))).ok).toBe(false); expect(h.db.tables.aria_plans[0]).toMatchObject({ status: 'proposed', approved_at: null })
  })
  it('a page from before this carries no print and is answered as it was', async () => expect((await approvePlan('p', 'a', 'o')).ok).toBe(true))
})
