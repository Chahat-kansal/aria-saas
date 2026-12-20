import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Call, Result } from '@/lib/aria/test-fakes/recording-supabase'

/**
 * FEEDBACK-LEARN-1 P2 — repeated 👎s on one topic → a PROPOSED house rule; only the owner activates it.
 *
 * MUTATION CHECKS (docs/aria/RUN-FEEDBACK-LEARN-1.md): write proposals with is_active true → "never
 * auto-activates" goes red; drop the memory gate → "memory paused" goes red; MIN_CLUSTER 3 → 2 →
 * "two is not a pattern" goes red; drop the is_incognito filter in loadDownvotes → "private chats
 * excluded" goes red; drop the open-proposal guard from confirm → its test goes red.
 */
const h = vi.hoisted(() => ({
  resolver: (() => ({ data: null, error: null })) as (c: Call) => Result,
  gate: { allowed: true, settings: { readable: true, memoryEnabled: true, sensitiveOptIn: false } } as Record<string, unknown>,
}))
const fake = await vi.hoisted(async () => {
  const { makeRecordingSupabase } = await import('@/lib/aria/test-fakes/recording-supabase')
  return makeRecordingSupabase(c => h.resolver(c))
})
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake.client }))
vi.mock('@/lib/aria/memory/write-gate', async orig => ({
  ...(await orig<typeof import('@/lib/aria/memory/write-gate')>()),
  memoryWriteGate: async () => h.gate,
}))

import { topicOf, ruleFor, clusterDownvotes, shouldPropose, proposeRulesFromFeedback, confirmProposal, dismissProposal, listProposals, proposalQuestion, MIN_CLUSTER } from './rule-proposals'
import { loadDownvotes, type Downvote } from './downvotes'
import { has, writeOf } from '@/lib/aria/test-fakes/recording-supabase'

const BID = 'b1'
const ID = '0b6f8d3e-1c2a-4b5c-9d8e-7f6a5b4c3d2e'
const dv = (i: number, question: string, reason: string | null = null, code: Downvote['reasonCode'] = 'wrong_number'): Downvote => ({
  id: 'f' + i, conversationId: 'c' + i, messageTs: `2026-12-1${i}T01:00:00.000Z`, reasonCode: code, reason, ratedAt: `2026-12-1${i}T02:00:00.000Z`,
  question, answer: 'a', model: null, provider: null, anchors: [], answerIncomplete: false,
})
const TAKINGS = [dv(1, 'What did I take today?', 'GST was left out'), dv(2, 'How were sales yesterday?'), dv(3, 'What was my revenue this week?', 'is that inc GST?')]

/** Thread rows the downvote join reads: question + answer stamped like the feedback rows. */
const threadFor = (d: Downvote) => ({ id: d.conversationId, messages: [{ role: 'user', content: d.question, ts: '2026-12-01T00:00:00.000Z' }, { role: 'assistant', content: 'a', ts: d.messageTs }] })
const feedbackRow = (d: Downvote) => ({ id: d.id, conversation_id: d.conversationId, message_ts: d.messageTs, reason_code: d.reasonCode, reason: d.reason, created_at: d.ratedAt, updated_at: d.ratedAt })
function world(dvs: Downvote[], existing: unknown[] = [], opts: { incognito?: string[] } = {}) {
  return (c: Call): Result => {
    if (c.table === 'aria_message_feedback') return { data: dvs.map(feedbackRow), error: null }
    if (c.table === 'aria_conversations') return { data: dvs.filter(d => !(opts.incognito ?? []).includes(d.conversationId)).map(threadFor), error: null }
    if (c.table === 'aria_business_memory' && !writeOf(c)) return { data: existing, error: null }
    return { data: null, error: null }
  }
}
beforeEach(() => {
  fake.calls.length = 0
  h.resolver = () => ({ data: null, error: null })
  h.gate = { allowed: true, settings: { readable: true, memoryEnabled: true, sensitiveOptIn: false } }
})

describe('topics and wording — code-first, fixed wording', () => {
  it('topic from the question, most specific first; the note when the question says nothing', () => {
    expect(topicOf('What did I take today?')).toBe('takings')
    expect(topicOf('How much GST on my sales?')).toBe('gst_bas')
    expect(topicOf('Hi', 'the roster cost was wrong')).toBe('staff')
    expect(topicOf('Hi', null)).toBeNull()
  })
  it('a GST note on takings → "always say whether they include GST"; reasons word the rest', () => {
    expect(ruleFor('takings', 'wrong_number', ['GST was left out'])).toMatch(/always say whether they include GST/)
    expect(ruleFor('takings', 'not_what_i_asked', [])).toMatch(/answer exactly what was asked first/)
    expect(ruleFor('stock', 'wrong_advice', [])).toMatch(/^Advice about stock/)
    expect(ruleFor('margins', null, [])).not.toMatch(/\$|\d/) // never a figure
  })
  it('the card question carries the measured count, or says "several" when it is unknown (never 0)', () => {
    expect(proposalQuestion(3, 'takings', 'R.')).toMatch(/You’ve marked 3 answers about takings wrong\. Make this a house rule\? “R\.”/)
    expect(proposalQuestion(null, 'takings', 'R.')).toMatch(/several/)
  })
})

describe('clusterDownvotes', () => {
  it('two is not a pattern; three is', () => {
    expect(clusterDownvotes(TAKINGS.slice(0, 2))).toEqual([])
    const [c] = clusterDownvotes(TAKINGS)
    expect(MIN_CLUSTER).toBe(3)
    expect(c).toMatchObject({ topic: 'takings', count: 3, dominantReason: 'wrong_number' })
    expect(c!.rule).toMatch(/include GST/)
  })
  it('the same answer rated twice counts once', () => {
    expect(clusterDownvotes([TAKINGS[0]!, { ...TAKINGS[0]!, id: 'dup' }, TAKINGS[1]!])).toEqual([])
  })
  it('a sensitive topic is flagged', () => {
    const s = [dv(1, 'staff costs?', 'she got a written warning'), dv(2, 'wages this week?'), dv(3, 'roster cost?')]
    expect(clusterDownvotes(s)[0]!.sensitive).toBe(true)
  })
})

describe('shouldPropose — never a duplicate', () => {
  const c = clusterDownvotes(TAKINGS)[0]!
  it('an open proposal or an active rule blocks it', () => {
    expect(shouldPropose(c, [{ topic: 'feedback:takings', is_active: false, deleted_at: null }], TAKINGS)).toBe(false)
    expect(shouldPropose(c, [{ topic: 'feedback:takings', is_active: true, deleted_at: null }], TAKINGS)).toBe(false)
  })
  it('dismissed → only after MIN_CLUSTER new 👎s', () => {
    const put = [{ topic: 'feedback:takings', is_active: false, deleted_at: '2026-12-12T00:00:00.000Z' }]
    expect(shouldPropose(c, put, TAKINGS)).toBe(false) // only 2 after it
    expect(shouldPropose(c, put, [...TAKINGS, dv(4, 'sales?'), dv(5, 'takings?')])).toBe(true)
    expect(shouldPropose(c, [], TAKINGS)).toBe(true)
  })
})

describe('loadDownvotes', () => {
  it('private chats excluded at the thread read; a rating whose thread is not returned is dropped', async () => {
    h.resolver = world(TAKINGS, [], { incognito: ['c2'] })
    const r = await loadDownvotes(BID)
    expect(r.ok && r.rows.map(x => x.id)).toEqual(['f1', 'f3'])
    const conv = fake.calls.find(c => c.table === 'aria_conversations')!
    expect(has(conv, 'eq', 'is_incognito', false)).toBe(true)
    expect(has(conv, 'eq', 'business_id', BID)).toBe(true)
    expect(r.ok && r.rows[0]!.question).toBe('What did I take today?')
  })
  it('a failed read is a failure, never "none"', async () => {
    h.resolver = () => ({ data: null, error: { message: 'boom' } })
    expect(await loadDownvotes(BID)).toEqual({ ok: false, error: 'boom' })
  })
})

describe('proposeRulesFromFeedback', () => {
  it('writes a PROPOSED house rule — inactive, signal, feedback:<topic> — never an active one', async () => {
    h.resolver = world(TAKINGS)
    expect(await proposeRulesFromFeedback(BID)).toEqual({ proposed: 1 })
    const w = writeOf(fake.calls.find(c => c.table === 'aria_business_memory' && writeOf(c))!)!
    expect(w.name).toBe('insert')
    expect(w.args[0]).toEqual([expect.objectContaining({ business_id: BID, kind: 'house_rule', source_type: 'signal', is_active: false, topic: 'feedback:takings', sensitivity: 'normal' })])
  })
  it('never auto-activates: no write anywhere sets is_active true', async () => {
    h.resolver = world([...TAKINGS, dv(4, 'stock levels?'), dv(5, 'reorder?'), dv(6, 'inventory?')])
    await proposeRulesFromFeedback(BID)
    const writes = fake.calls.map(writeOf).filter(Boolean)
    expect(writes.length).toBeGreaterThan(0)
    expect(JSON.stringify(writes.map(w => w!.args[0]))).not.toMatch(/"is_active":true/)
  })
  it('memory paused (or settings unreadable) → nothing read, nothing written', async () => {
    h.gate = { allowed: false, reason: 'memory_paused' }
    h.resolver = world(TAKINGS)
    expect(await proposeRulesFromFeedback(BID)).toEqual({ proposed: 0, skipped: 'memory_paused' })
    expect(fake.calls.length).toBe(0)
  })
  it('a sensitive cluster: skipped unless opted in, then marked sensitive', async () => {
    const s = [dv(1, 'staff costs?', 'she got a written warning'), dv(2, 'wages this week?'), dv(3, 'roster cost?')]
    h.resolver = world(s)
    expect(await proposeRulesFromFeedback(BID)).toEqual({ proposed: 0 })
    fake.calls.length = 0
    h.gate = { allowed: true, settings: { readable: true, memoryEnabled: true, sensitiveOptIn: true } }
    expect(await proposeRulesFromFeedback(BID)).toEqual({ proposed: 1 })
    const w = writeOf(fake.calls.find(c => writeOf(c))!)!
    expect((w.args[0] as Array<Record<string, unknown>>)[0]!.sensitivity).toBe('sensitive')
  })
  it('an open proposal for the topic → no duplicate', async () => {
    h.resolver = world(TAKINGS, [{ topic: 'feedback:takings', is_active: false, deleted_at: null }])
    expect(await proposeRulesFromFeedback(BID)).toEqual({ proposed: 0 })
  })
})

describe('the owner decides', () => {
  it('confirm: guarded to this business’s OPEN feedback proposal, then active + owner_stated (+ their words)', async () => {
    h.resolver = c => (writeOf(c) ? { data: { id: ID }, error: null } : { data: { id: ID }, error: null })
    expect(await confirmProposal(BID, ID, 'Always say if takings include GST.')).toEqual({ ok: true })
    const upd = fake.calls.find(c => writeOf(c))!
    for (const [k, v] of [['business_id', BID], ['kind', 'house_rule'], ['source_type', 'signal'], ['is_active', false]] as const) expect(has(upd, 'eq', k, v)).toBe(true)
    expect(writeOf(upd)!.args[0]).toMatchObject({ is_active: true, source_type: 'owner_stated', content: 'Always say if takings include GST.', confidence: 1, importance: 9 })
  })
  it('confirm: a closed or foreign proposal is 404 and nothing is written', async () => {
    h.resolver = () => ({ data: null, error: null })
    expect(await confirmProposal(BID, ID)).toMatchObject({ ok: false, status: 404 })
    expect(fake.calls.some(c => writeOf(c))).toBe(false)
  })
  it('confirm: too-short words are refused', async () => {
    expect(await confirmProposal(BID, ID, 'no')).toMatchObject({ ok: false, status: 422 })
  })
  it('dismiss: soft — deleted_at + owner_dismissed_proposal, only on an open proposal', async () => {
    h.resolver = () => ({ data: { id: ID }, error: null })
    expect(await dismissProposal(BID, ID)).toEqual({ ok: true })
    const upd = fake.calls.find(c => writeOf(c))!
    expect(writeOf(upd)!.args[0]).toMatchObject({ deleted_reason: 'owner_dismissed_proposal' })
    expect(writeOf(upd)!.args[0]).not.toHaveProperty('is_active', true)
    expect(has(upd, 'is', 'deleted_at', null)).toBe(true)
  })
  it('list: open proposals with the measured count; unknown when the 👎s cannot be read', async () => {
    const row = { id: ID, content: 'R.', topic: 'feedback:takings', created_at: '2026-12-20T00:00:00Z' }
    h.resolver = c => c.table === 'aria_business_memory' ? { data: [row], error: null } : world(TAKINGS)(c)
    const r = await listProposals(BID)
    expect(r.ok && r.proposals[0]).toMatchObject({ topic: 'takings', evidence_count: 3, rule: 'R.' })
    h.resolver = c => c.table === 'aria_business_memory' ? { data: [row], error: null } : { data: null, error: { message: 'x' } }
    const r2 = await listProposals(BID)
    expect(r2.ok && r2.proposals[0]!.evidence_count).toBeNull()
  })
})
