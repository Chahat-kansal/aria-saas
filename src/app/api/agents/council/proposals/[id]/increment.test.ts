import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 — PATCH /api/agents/council/proposals/[id]
//
// D1: approving a proposal that executes must add one to the session's executed_actions. Before
// the fix the route wrote `supabaseAdmin.rpc('increment', ...)` (a query builder) as the value.
// MUTATION CHECK: restore the old `.update({ executed_actions: supabaseAdmin.rpc(...) })` → red.
//
// Follow-up: the approve / claim / executed / rejected writes check their errors (500).
// MUTATION CHECK: drop any one `if (...Err) return ... 500` line → its test goes red.
//
// Idempotency: execution runs at most once. The fake below keeps ONE proposal row and applies the
// claim's conditions (`executed_at is null` AND no `outcome_data.executing`) for real, so two
// concurrent approves race on the same state, as they would on the database.
// MUTATION CHECK: delete the claim's `.is('executed_at', null)` / `.or(...)` filters → the
// concurrency test goes red (executeProposal runs twice).

type Row = { id: string; session_id: string; executed_at: string | null; outcome_data: Record<string, unknown> | null; council_decision: string | null }
let row: Row
const updates: { table: string; row: Record<string, unknown> }[] = []
// The n-th update to agent_council_proposals fails when set (1-based; 0 = none).
// Order on approve: 1 decision, 2 claim, 3 executed/outcome.
let failProposalUpdate = 0
let proposalUpdates = 0

function builder(table: string) {
  const state: { op: string; patch?: Record<string, unknown>; conds: Array<(r: Row) => boolean>; returning: boolean } = { op: 'select', conds: [], returning: false }
  const b: Record<string, unknown> = {}
  const result = async () => {
    // yield so concurrent requests interleave like real network calls
    await Promise.resolve()
    if (state.op === 'update') {
      if (table === 'agent_council_proposals') {
        if (++proposalUpdates === failProposalUpdate) return { data: null, error: { message: 'write refused' } }
        const match = state.conds.every((c) => c(row))
        if (match) Object.assign(row, state.patch)
        return { data: state.returning ? (match ? [{ id: row.id }] : []) : null, error: null }
      }
      return { data: null, error: null }
    }
    if (table === 'agent_council_proposals') {
      return { data: { ...row, agent_council_sessions: { business_id: 'b1' } }, error: null }
    }
    if (table === 'agent_council_sessions') return { data: { executed_actions: 2 }, error: null }
    return { data: null, error: null }
  }
  b.select = () => { if (state.op === 'update') state.returning = true; return b }
  b.eq = () => b
  b.is = (col: keyof Row, v: null) => { state.conds.push((r) => r[col] === v); return b }
  b.or = (expr: string) => {
    if (expr === 'outcome_data.is.null,outcome_data->>executing.is.null') {
      state.conds.push((r) => r.outcome_data == null || r.outcome_data.executing == null)
    } else throw new Error('unexpected or(): ' + expr)
    return b
  }
  b.update = (patch: Record<string, unknown>) => { state.op = 'update'; state.patch = patch; updates.push({ table, row: patch }); return b }
  b.maybeSingle = () => result()
  b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => result().then(res, rej)
  return b
}

const admin = { from: vi.fn((t: string) => builder(t)), rpc: vi.fn(() => ({ fake: 'builder' })) }

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: admin }))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'b1' }, error: null }) }) }) }) }),
  }),
}))
const executeProposal = vi.fn(async (): Promise<{ success: boolean; outcome: Record<string, unknown> }> => {
  await new Promise((r) => setTimeout(r, 5))
  return { success: true, outcome: { ok: 1 } }
})
vi.mock('@/lib/agents/council-executor', () => ({ executeProposal: () => executeProposal() }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

beforeEach(() => {
  updates.length = 0; failProposalUpdate = 0; proposalUpdates = 0; executeProposal.mockClear()
  row = { id: 'p1', session_id: 's1', executed_at: null, outcome_data: null, council_decision: 'approved' }
})

const patch = async (decision: string) => {
  const { PATCH } = await import('./route')
  return (PATCH as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://aria.test/x', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision }),
  }), { params: { id: 'p1' } })
}

describe('PATCH /api/agents/council/proposals/[id]', () => {
  it('approving an executed proposal writes executed_actions = previous + 1', async () => {
    const res = await patch('approved')
    expect(res.status).toBe(200)
    const inc = updates.filter((u) => u.table === 'agent_council_sessions')
    expect(inc).toHaveLength(1)
    expect(inc[0].row).toEqual({ executed_actions: 3 })
  })

  it('approve write fails → 500, and nothing is executed', async () => {
    failProposalUpdate = 1
    const res = await patch('approved')
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'write refused' })
    expect(executeProposal).not.toHaveBeenCalled()
  })
  it('claim write fails → 500, and nothing is executed', async () => {
    failProposalUpdate = 2
    expect((await patch('approved')).status).toBe(500)
    expect(executeProposal).not.toHaveBeenCalled()
  })
  it('executed write fails → 500', async () => {
    failProposalUpdate = 3
    expect((await patch('approved')).status).toBe(500)
  })
  it('reject write fails → 500', async () => {
    failProposalUpdate = 1
    expect((await patch('rejected')).status).toBe(500)
  })

  it('an already-executed proposal → 409, not executed again', async () => {
    row.executed_at = '2026-12-01T00:00:00Z'
    const res = await patch('approved')
    expect(res.status).toBe(409)
    expect(executeProposal).not.toHaveBeenCalled()
    // refused before any write: the decision row is not touched again
    expect(updates.filter((u) => u.table === 'agent_council_proposals')).toHaveLength(0)
  })
  it('two concurrent approves → exactly one executes, the other gets 409', async () => {
    const [a, b] = await Promise.all([patch('approved'), patch('approved')])
    expect([a.status, b.status].sort()).toEqual([200, 409])
    expect(executeProposal).toHaveBeenCalledTimes(1)
  })
  it('a proposal mid-execution (claimed) → 409', async () => {
    row.outcome_data = { executing: true, claimed_at: '2026-12-18T00:00:00Z' }
    expect((await patch('approved')).status).toBe(409)
    expect(executeProposal).not.toHaveBeenCalled()
  })
  it('a failed execution can be retried (no claim left behind)', async () => {
    executeProposal.mockResolvedValueOnce({ success: false, outcome: { error: 'x' } })
    expect((await patch('approved')).status).toBe(200)
    expect(row.outcome_data).toEqual({ error: 'x' })
    expect((await patch('approved')).status).toBe(200)
    expect(executeProposal).toHaveBeenCalledTimes(2)
  })
  it('an execution that throws releases the claim', async () => {
    executeProposal.mockRejectedValueOnce(new Error('boom'))
    await expect(patch('approved')).rejects.toThrow('boom')
    expect(row.outcome_data).toEqual({ error: 'boom' })
    expect(row.executed_at).toBeNull()
  })
})
