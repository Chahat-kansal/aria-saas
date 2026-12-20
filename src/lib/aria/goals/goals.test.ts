import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { has, writeOf, type Call, type Result } from '@/lib/aria/test-fakes/recording-supabase'

/**
 * PARITY-FEAT-1 P4 — goals and memory.
 * MUTATION CHECKS (RUN-PARITY-FEAT-1.md): drop the "no progress figure has been measured" line from
 * goalFact → its test goes red; drop the archived_at stamp → "archiving stamps archived_at" goes red;
 * drop the owned-goal check in the thread route → "a foreign goal cannot be linked" goes red; drop
 * one strategy's turnGoalFact() → the prompt-site rail goes red; make semanticRecall ignore
 * MIN_SIMILARITY → its test goes red; make the edit keep a stale embedding → its test goes red.
 */
const h = vi.hoisted(() => ({ resolver: (() => ({ data: null, error: null })) as (c: Call) => Result, embed: null as number[] | null }))
const fake = await vi.hoisted(async () => {
  const { makeRecordingSupabase } = await import('@/lib/aria/test-fakes/recording-supabase')
  return makeRecordingSupabase(c => h.resolver(c))
})
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake.client }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fake.client }))
vi.mock('@/lib/aria/providers/openai', () => ({ embedText: async () => h.embed }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fake.client, userId: 'u1', businessId: 'b1' }),
}))
import { validateGoal, goalFact, loadTurnGoal } from './goals'
import { runInTurnScope, setTurnGoal, turnGoal } from '@/lib/aria/privacy/turn-scope'
import { semanticRecall, embeddingColumns, mergeRecall, validVector, toPgVector, MIN_SIMILARITY } from '@/lib/aria/memory/semantic'

const GID = '0b6f8d3e-1c2a-4b5c-9d8e-7f6a5b4c3d2e'
const NOW = '2026-12-20T00:00:00.000Z'
const VEC = Array.from({ length: 1536 }, (_, i) => (i % 7) / 10)
type H = (r: Request, c?: unknown) => Promise<Response>
const json = (method: string, body: unknown) => new Request('http://x', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
beforeEach(() => { fake.calls.length = 0; h.resolver = () => ({ data: null, error: null }); h.embed = null; delete process.env.OPENAI_API_KEY })

describe('validateGoal mirrors every aria_goals CHECK', () => {
  it('a name is required, trimmed, ≤ 120', () => {
    expect(validateGoal({ title: '  ' }, null, NOW).ok).toBe(false)
    expect(validateGoal({ title: 'x'.repeat(121) }, null, NOW).ok).toBe(false)
    expect(validateGoal({ title: '  Christmas   trading ' }, null, NOW)).toEqual({ ok: true, row: { title: 'Christmas trading' } })
  })
  it('a target needs both what it tracks and a number, and a unit', () => {
    expect(validateGoal({ title: 'a', target_metric: 'revenue' }, null, NOW).ok).toBe(false)
    expect(validateGoal({ title: 'a', target_value: 5 }, null, NOW).ok).toBe(false)
    expect(validateGoal({ title: 'a', target_metric: 'revenue', target_value: 5 }, null, NOW).ok).toBe(false)
    expect(validateGoal({ title: 'a', target_metric: 'revenue', target_value: '5000', target_unit: 'aud' }, null, NOW))
      .toEqual({ ok: true, row: { title: 'a', target_metric: 'revenue', target_value: 5000, target_unit: 'aud' } })
    expect(validateGoal({ title: 'a', target_metric: 'vibes', target_value: 1, target_unit: 'count' }, null, NOW).ok).toBe(false)
  })
  it('end before start is refused; bad dates refused', () => {
    expect(validateGoal({ title: 'a', period_start: '2026-12-20', period_end: '2026-12-01' }, null, NOW).ok).toBe(false)
    expect(validateGoal({ title: 'a', period_start: '20/12/2026' }, null, NOW).ok).toBe(false)
  })
  it('archiving stamps archived_at; un-archiving clears it; a patch only writes what it names', () => {
    const cur = { title: 'a', status: 'active', archived_at: null }
    expect(validateGoal({ status: 'archived' }, cur, NOW)).toEqual({ ok: true, row: { status: 'archived', archived_at: NOW, updated_at: NOW } })
    expect(validateGoal({ status: 'active' }, { ...cur, status: 'archived', archived_at: 'x' }, NOW)).toEqual({ ok: true, row: { status: 'active', archived_at: null, updated_at: NOW } })
    expect(validateGoal({ instructions: 'hampers' }, cur, NOW)).toEqual({ ok: true, row: { instructions: 'hampers', updated_at: NOW } })
  })
  it('a patch that clears the metric but leaves the value is refused (judged on the row after the write)', () => {
    expect(validateGoal({ target_metric: null }, { title: 'a', target_metric: 'revenue', target_value: 5, target_unit: 'aud' }, NOW).ok).toBe(false)
  })
})

describe('goalFact — the owner’s words, and no invented progress', () => {
  const g = { id: GID, title: 'Christmas trading', instructions: 'Push hampers. Closed 25–26 Dec.', target_metric: 'revenue', target_value: 30000, target_unit: 'aud', baseline_value: 22000, period_start: '2026-12-01', period_end: '2026-12-31', status: 'active' }
  it('carries title, the owner’s target and starting point labelled as theirs, period and instructions', () => {
    const f = goalFact(g)
    expect(f).toContain('"Christmas trading"')
    expect(f).toContain("The owner's own target: Revenue $30000.00")
    expect(f).toContain("the owner's starting point: $22000.00")
    expect(f).toContain('2026-12-01 to 2026-12-31')
    expect(f).toContain('Push hampers.')
  })
  it('states that no progress figure has been measured (RULE 19 — the fact, not a prohibition)', () => {
    expect(goalFact(g)).toContain('No progress figure toward this target has been measured')
    expect(goalFact({ ...g, target_metric: null, target_value: null })).not.toContain('target')
  })
  it('outside a goal: nothing at all', () => {
    expect(goalFact(null)).toBe('')
  })
  it('the turn carries its goal only inside its own scope', async () => {
    await runInTurnScope(async () => { setTurnGoal(g); await Promise.resolve(); expect(turnGoal()?.title).toBe('Christmas trading') })
    expect(turnGoal()).toBeNull()
  })
  it('loadTurnGoal: business-scoped; archived or foreign goals are not carried', async () => {
    h.resolver = () => ({ data: { ...g, status: 'archived', target_value: '30000' }, error: null })
    expect(await loadTurnGoal('b1', GID)).toBeNull()
    h.resolver = () => ({ data: { ...g, target_value: '30000' }, error: null })
    expect((await loadTurnGoal('b1', GID))?.target_value).toBe(30000)
    expect(has(fake.calls.at(-1)!, 'eq', 'business_id', 'b1')).toBe(true)
    expect(await loadTurnGoal('b1', 'not-a-uuid')).toBeNull()
  })
})

describe('PROMPT-SITE RAIL — every lane that carries talkStyleFact also carries the goal', () => {
  const root = join(__dirname, '..', '..', '..')
  for (const f of ['lib/aria/ask/strategies/main.ts', 'lib/aria/ask/strategies/general.ts', 'lib/aria/ask/strategies/answer-council.ts']) {
    it(f, () => {
      const src = readFileSync(join(root, f), 'utf8')
      const talk = (src.match(/talkStyleFact\(/g) ?? []).length
      const goal = (src.match(/turnGoalFact\(\)/g) ?? []).length
      expect(talk).toBeGreaterThan(0)
      expect(goal).toBe(talk)
    })
  }
})

describe('goal routes', () => {
  it('POST creates in this business, active, by this user', async () => {
    h.resolver = () => ({ data: { id: GID, title: 'Waste' }, error: null })
    const { POST } = await import('@/app/api/aria/goals/route')
    const res = await (POST as unknown as H)(json('POST', { title: 'Waste', target_metric: 'waste_cost', target_value: 200, target_unit: 'aud' }))
    expect(res.status).toBe(200)
    expect(writeOf(fake.calls[0]!)!.args[0]).toMatchObject({ business_id: 'b1', created_by: 'u1', status: 'active', title: 'Waste', target_value: 200 })
  })
  it('POST with a broken target is a 400 with a sentence', async () => {
    const { POST } = await import('@/app/api/aria/goals/route')
    const res = await (POST as unknown as H)(json('POST', { title: 'x', target_metric: 'revenue' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/number/)
  })
  it('GET detail lists the goal’s chats (never private ones) and files (never private-chat ones)', async () => {
    h.resolver = c => c.table === 'aria_goals' ? { data: { id: GID, title: 'x' }, error: null } : { data: [], error: null }
    const { GET } = await import('@/app/api/aria/goals/[id]/route')
    expect((await (GET as unknown as H)(new Request('http://x'), { params: { id: GID } })).status).toBe(200)
    const chats = fake.calls.find(c => c.table === 'aria_conversations')!
    const files = fake.calls.find(c => c.table === 'aria_tenant_files')!
    expect(has(chats, 'eq', 'is_incognito', false) && has(chats, 'eq', 'business_id', 'b1')).toBe(true)
    expect(has(files, 'is', 'purge_after', null) && has(files, 'eq', 'business_id', 'b1')).toBe(true)
  })
  it('a foreign (or archived) goal cannot be linked to a thread', async () => {
    h.resolver = () => ({ data: null, error: null })
    const { PATCH } = await import('@/app/api/aria/ask/thread/route')
    const res = await (PATCH as unknown as H)(json('PATCH', { id: 'c1', goal_id: GID }))
    expect(res.status).toBe(404)
    expect(fake.calls.some(c => c.table === 'aria_conversations')).toBe(false)
  })
  it('an owned goal links the thread, business-scoped; null takes it out', async () => {
    h.resolver = c => c.table === 'aria_goals' ? { data: { id: GID }, error: null } : { data: { id: 'c1', goal_id: GID }, error: null }
    const { PATCH } = await import('@/app/api/aria/ask/thread/route')
    expect((await (PATCH as unknown as H)(json('PATCH', { id: 'c1', goal_id: GID }))).status).toBe(200)
    const up = fake.calls.find(c => c.table === 'aria_conversations')!
    expect(writeOf(up)!.args[0]).toEqual({ goal_id: GID })
    expect(has(up, 'eq', 'business_id', 'b1')).toBe(true)
  })
})

describe('memory by meaning — never a dependency', () => {
  it('no key: no embedding columns, no recall request', async () => {
    expect(await embeddingColumns('We open at 7', 'b1')).toEqual({})
    expect(await semanticRecall('b1', 'when do we open')).toEqual([])
    expect(fake.calls).toHaveLength(0)
  })
  it('with a key: both columns or neither (the CHECK)', async () => {
    process.env.OPENAI_API_KEY = 'k'
    h.embed = VEC
    expect(await embeddingColumns('x', 'b1')).toEqual({ embedding: toPgVector(VEC), embedding_model: 'text-embedding-3-small' })
    h.embed = [1, 2, 3]
    expect(await embeddingColumns('x', 'b1')).toEqual({})
    expect(validVector(VEC)).toBe(true)
  })
  it('recall goes through aria_memory_recall and drops weak matches', async () => {
    process.env.OPENAI_API_KEY = 'k'
    h.embed = VEC
    h.resolver = c => c.table === 'rpc:aria_memory_recall' ? { data: [
      { id: 'm1', kind: 'fact', topic: null, content: 'We open at 7', importance: 7, similarity: 0.8 },
      { id: 'm2', kind: 'fact', topic: null, content: 'Unrelated', importance: 9, similarity: MIN_SIMILARITY - 0.01 },
    ], error: null } : { data: null, error: null }
    const r = await semanticRecall('b1', 'when do we open', 6)
    expect(r.map(m => m.id)).toEqual(['m1'])
    expect(fake.calls[0]!.ops[0]!.args[0]).toMatchObject({ p_business_id: 'b1', p_k: 6 })
  })
  it('a failed recall is [] (keyword recall carries on)', async () => {
    process.env.OPENAI_API_KEY = 'k'
    h.embed = VEC
    h.resolver = () => ({ data: null, error: { message: 'x' } })
    expect(await semanticRecall('b1', 'q')).toEqual([])
  })
  it('mergeRecall: meaning first, no duplicates, capped', () => {
    expect(mergeRecall([{ id: 'a', content: 'A' }], [{ id: 'b', content: 'B' }, { id: 'a', content: 'A' }, { id: 'c', content: 'C' }], 2).map(m => m.id)).toEqual(['a', 'b'])
  })
})

describe('the owner edits what Aria remembers', () => {
  it('an edit stamps owner_edited_at and CLEARS a stale embedding when none can be made', async () => {
    h.resolver = c => c.ops.some(o => o.name === 'update') ? { data: { id: 'm1' }, error: null } : { data: { id: 'm1', is_active: true, superseded_by: null, deleted_at: null }, error: null }
    const { PATCH } = await import('@/app/api/aria/memory/route')
    const res = await (PATCH as unknown as H)(json('PATCH', { id: 'm1', content: 'We open at 6:30 on weekdays' }))
    expect(res.status).toBe(200)
    const w = writeOf(fake.calls.find(c => c.ops.some(o => o.name === 'update'))!)!.args[0] as Record<string, unknown>
    expect(w).toMatchObject({ content: 'We open at 6:30 on weekdays', embedding: null, embedding_model: null })
    expect(w.owner_edited_at).toBeTruthy()
  })
  it('pause → inactive; resuming a superseded memory is refused (history is never revived)', async () => {
    h.resolver = c => c.ops.some(o => o.name === 'update') ? { data: { id: 'm1' }, error: null } : { data: { id: 'm1', is_active: false, superseded_by: 'm2', deleted_at: null }, error: null }
    const { PATCH } = await import('@/app/api/aria/memory/route')
    expect((await (PATCH as unknown as H)(json('PATCH', { id: 'm1', paused: false }))).status).toBe(409)
    expect((await (PATCH as unknown as H)(json('PATCH', { id: 'm1', paused: true }))).status).toBe(200)
    expect(writeOf(fake.calls.find(c => c.ops.some(o => o.name === 'update'))!)!.args[0]).toEqual({ is_active: false })
  })
  it('forget this chat: both provenance shapes, soft, this business only, counted once', async () => {
    h.resolver = c => {
      if (c.table === 'aria_conversations') return { data: { id: GID }, error: null }
      if (has(c, 'eq', 'source_conversation_id', GID)) return { data: [{ id: 'm1' }, { id: 'm2' }], error: null }
      return { data: [{ id: 'm2' }, { id: 'm3' }], error: null }
    }
    const { POST } = await import('@/app/api/aria/memory/forget/route')
    const j = await (await (POST as unknown as H)(json('POST', { conversation_id: GID }))).json()
    expect(j).toEqual({ ok: true, forgotten: 3 })
    const updates = fake.calls.filter(c => c.table === 'aria_business_memory')
    expect(updates).toHaveLength(2)
    for (const u of updates) {
      expect(writeOf(u)!.name).toBe('update')
      expect(writeOf(u)!.args[0]).toMatchObject({ deleted_reason: 'owner_forgot_chat', is_active: false })
      expect(has(u, 'eq', 'business_id', 'b1')).toBe(true)
    }
  })
})
