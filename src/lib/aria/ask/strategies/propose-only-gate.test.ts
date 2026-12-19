import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * ASK-QUALITY-2 P6 — PROPOSE-ONLY IS ENFORCED ON THE SERVER. Founder: "nothing automatic — main Aria
 * goes through a gate by me". Before this, `propose_only` lived only in the client: the pending-action
 * lane handed a staged bulk_price_update / create_roster to executeAction on any "yes".
 */
const executeAction = vi.fn(async () => ({ ok: true, affected_count: 3 }))
vi.mock('@/lib/aria/ask/action-executor', () => ({ executeAction: (...a: unknown[]) => (executeAction as (...x: unknown[]) => unknown)(...a) }))
vi.mock('@/lib/aria/answer-council', () => ({ runAriaCouncil: async () => null }))
vi.mock('@/lib/aria/get-business-context', () => ({ getBusinessContext: async () => '' }))
const inserts: Array<{ table: string; row: Record<string, unknown> }> = []
vi.mock('@/lib/supabase-admin', () => {
  const q = (table: string) => {
    const o: Record<string, unknown> = {}
    Object.assign(o, {
      select: () => o, eq: () => o,
      maybeSingle: async () => ({ data: { pending_action: staged.current }, error: null }),
      insert: async (row: Record<string, unknown>) => { inserts.push({ table, row }); return { error: null } },
      update: () => o,
      then: (res: (v: { error: null }) => unknown) => Promise.resolve({ error: null }).then(res),
    })
    return o
  }
  return { supabaseAdmin: { from: (t: string) => q(t) } }
})
vi.mock('../pipeline/turn-persistence', async orig => ({
  ...(await orig<typeof import('../pipeline/turn-persistence')>()),
  upsertConversation: async (_b: string, _u: string, c: string | null) => c ?? 'c1',
}))
const staged = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }))

const { pendingActionStrategy } = await import('./pending-action')

const PLAN = (type: string) => ({ type, title: 'T ' + type, description: 'd', preview: [], affected_count: 3, payload: { price_change_type: 'increase_pct', price_change_value: 5, name: 'Week 1', week_start: '2026-12-21' }, estimated_impact: '$0', reversible: true, risk: 'low', requires_confirmation: true })
const rls = {
  from: () => {
    const o: Record<string, unknown> = {}
    Object.assign(o, {
      select: () => o, eq: () => o, update: () => o,
      maybeSingle: async () => ({ data: { pending_action: staged.current, pending_action_expires_at: new Date(Date.now() + 600_000).toISOString() }, error: null }),
      then: (res: (v: { error: null }) => unknown) => Promise.resolve({ error: null }).then(res),
    })
    return o
  },
}
const ARGS = (message: string) => ({
  input: { req: new Request('http://x'), bid: 'b1', userId: 'u1', supabase: rls, message, conversationId: 'c1', attachments: [], clientMessages: [], noticeRef: null, branchIntent: { mode: 'append' as const } },
  understanding: {} as never,
  grounding: { kind: 'none', anchorSet: { figures: [], queries: [], emptyReason: 'x' } } as never,
  strategy: { name: 'pending_action', reason: 't' } as never,
}) as never

beforeEach(() => { executeAction.mockClear(); inserts.length = 0 })

describe('ASK-QUALITY-2 P6 · a propose-only action never executes on "yes"', () => {
  for (const type of ['bulk_price_update', 'create_roster']) {
    it(`${type}: "yes" saves it as a plan (aria_actions, proposed) and executeAction is NEVER called`, async () => {
      staged.current = PLAN(type)
      const r = await pendingActionStrategy(ARGS('yes'))
      expect(executeAction).not.toHaveBeenCalled()
      expect(r?.lane).toBe('save_plan')
      expect(inserts.find(i => i.table === 'aria_actions')?.row.status).toBe('proposed')
      expect(String((r?.body as { response?: string }).response)).toMatch(/Plan saved/)
    })
  }

  it('CONTROL — a normal staged action (create_promotion) still executes on "yes"', async () => {
    staged.current = PLAN('create_promotion')
    const r = await pendingActionStrategy(ARGS('yes'))
    expect(executeAction).toHaveBeenCalledTimes(1)
    expect(r?.lane).toBe('pending_action')
  })
})

describe('ASK-QUALITY-2 P6 · /api/aria/ask/action', () => {
  const route = readFileSync(join(__dirname, '..', '..', '..', '..', 'app', 'api', 'aria', 'ask', 'action', 'route.ts'), 'utf8')
  it('cancel is scoped to the business in the query and checks its error', () => {
    const cancel = route.slice(route.indexOf("intent === 'cancel'"))
    expect(cancel).toMatch(/\.eq\('id', conversationId\)\.eq\('business_id', bid\)/)
    expect(cancel).toMatch(/if \(cancelErr\)/)
  })
  it('confirm refuses a propose-only action BEFORE executeAction is reached', () => {
    const confirm = route.slice(route.indexOf("intent === 'confirm'"), route.indexOf("intent === 'cancel'"))
    const gate = confirm.indexOf('isProposeOnly(parsedPending)')
    expect(gate).toBeGreaterThan(0)
    expect(gate).toBeLessThan(confirm.indexOf('executeAction('))
  })
})
