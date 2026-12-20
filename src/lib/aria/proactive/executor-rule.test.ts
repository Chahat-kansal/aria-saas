import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * PARITY-12 P1 — the owner's DENY rule is enforced inside executeAction (the one chokepoint for every Ask
 * write), after the kill switch and propose-only, before anything runs. Mutation: remove the denyRuleFor
 * block in action-executor.ts and the first test goes red (the action reaches the runner).
 */
const h = vi.hoisted(() => ({ writes: [] as Array<{ table: string; op: string; payload: unknown }>, deny: null as null | { rule_id: string; reason: string } }))
function chain(table: string) {
  const c: Record<string, unknown> = new Proxy({}, {
    get(_t, prop: string) {
      if (prop === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res)
      if (prop === 'maybeSingle') return async () => ({ data: null, error: null })
      return (...args: unknown[]) => {
        if (['update', 'insert', 'upsert', 'delete'].includes(prop)) h.writes.push({ table, op: prop, payload: args[0] })
        return c
      }
    },
  })
  return c
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => chain(t) } }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: async () => 0, setOutletStock: async () => ({}) }))
vi.mock('@/lib/aria/hypothesis/outcome-learning', () => ({ onActionExecuted: async () => undefined }))
vi.mock('@/lib/aria/proactive/rules-store', () => ({ denyRuleFor: async () => h.deny }))

const { executeAction } = await import('@/lib/aria/ask/action-executor')
const act = { type: 'adjust_stock', payload: { product_id: 'p1', adjust_type: 'add', quantity: 2 }, title: 't', description: 'd', preview: [], affected_count: 0, estimated_impact: '', reversible: true, risk: 'low', requires_confirmation: true } as never

beforeEach(() => { h.writes.length = 0; h.deny = null })

describe('executeAction honours the owner\'s standing DENY rule', () => {
  it('a matching deny rule refuses, logs the refusal with the rule id, and writes nothing else', async () => {
    h.deny = { rule_id: 'rule-9', reason: 'Your rule blocks this.' }
    const r = await executeAction(act, 'b1', 'u1')
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/Your rule blocks this\. Change the rule in Rules & alerts/)
    expect(h.writes.filter(w => w.table !== 'aria_action_log')).toEqual([])
    expect(JSON.stringify(h.writes.find(w => w.table === 'aria_action_log')?.payload)).toContain('standing_rule:rule-9')
  })

  it('no deny rule → the action proceeds to the runner (writes happen)', async () => {
    await executeAction(act, 'b1', 'u1')
    expect(h.writes.some(w => w.table !== 'aria_action_log' || !JSON.stringify(w.payload).includes('standing_rule'))).toBe(true)
  })
})
