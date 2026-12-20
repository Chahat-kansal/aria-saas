import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Call, Result } from '@/lib/aria/test-fakes/recording-supabase'

/**
 * FEEDBACK-LEARN-1 P1 — a 👎 reaches the next turn of the same chat; a 👍 adds nothing.
 *
 * MUTATION CHECKS (docs/aria/RUN-FEEDBACK-LEARN-1.md): let feedbackFact() answer a 👍 → "👍 adds
 * nothing" goes red; drop turnFeedbackFact() from one lane → the prompt-site rail goes red; drop the
 * business_id filter from the loader → "business-scoped" goes red; skip superseded answers wrongly
 * (take the last assistant message even if superseded) → "a superseded answer is not the previous
 * one" goes red.
 */
const h = vi.hoisted(() => ({ resolver: (() => ({ data: null, error: null })) as (c: Call) => Result }))
const fake = await vi.hoisted(async () => {
  const { makeRecordingSupabase } = await import('@/lib/aria/test-fakes/recording-supabase')
  return makeRecordingSupabase(c => h.resolver(c))
})
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake.client }))

import { feedbackFact, pickPreviousAnswerFeedback, previousAnswerTs, loadPreviousAnswerFeedback, turnFeedbackFact } from './feedback-learn'
import { runInTurnScope, setTurnFeedback } from '@/lib/aria/privacy/turn-scope'
import { has } from '@/lib/aria/test-fakes/recording-supabase'

const CID = '0b6f8d3e-1c2a-4b5c-9d8e-7f6a5b4c3d2e'
const T1 = '2026-12-20T01:00:00.000Z'
const T2 = '2026-12-20T01:05:00.000Z'
const thread = [
  { role: 'user', content: 'What did I take today?', ts: '2026-12-20T00:59:00.000Z' },
  { role: 'assistant', content: 'You took $10.50.', ts: T1 },
  { role: 'user', content: 'and yesterday?', ts: '2026-12-20T01:04:00.000Z' },
  { role: 'assistant', content: 'Yesterday was $20.', ts: T2 },
]
beforeEach(() => { fake.calls.length = 0; h.resolver = () => ({ data: null, error: null }) })

describe('feedbackFact — the line a prompt gets', () => {
  it('a 👎 with reason and note: the fact, the reason, the note, and correct-or-ask', () => {
    const f = feedbackFact({ rating: 'down', reasonCode: 'wrong_number', reason: 'GST was left out', messageTs: T2 })
    expect(f).toMatch(/OWNER FEEDBACK ON YOUR PREVIOUS ANSWER/)
    expect(f).toMatch(/A number is wrong/)
    expect(f).toMatch(/"GST was left out"/)
    expect(f).toMatch(/ask them one short question/)
    expect(f).not.toMatch(/\bNEVER\b/) // RULE 19 — a fact, not a prohibition
  })
  it('a 👎 with nothing said still tells the model, and says nothing was said', () => {
    const f = feedbackFact({ rating: 'down', reasonCode: null, reason: null, messageTs: T2 })
    expect(f).toMatch(/did not say what was wrong/)
    expect(f).toMatch(/ask the owner one short question/)
  })
  it('👍 adds nothing (no tokens); none adds nothing', () => {
    expect(feedbackFact({ rating: 'up', reasonCode: null, reason: null, messageTs: T2 })).toBe('')
    expect(feedbackFact(null)).toBe('')
  })
  it('turnFeedbackFact reads the turn scope; outside a scope it is empty', async () => {
    expect(turnFeedbackFact()).toBe('')
    await runInTurnScope(async () => {
      setTurnFeedback({ rating: 'down', reasonCode: 'wrong_advice', reason: null, messageTs: T2 })
      await Promise.resolve()
      expect(turnFeedbackFact()).toMatch(/The advice is wrong/)
    })
  })
})

describe('pickPreviousAnswerFeedback — only the answer just before this turn', () => {
  it('the previous answer is the last LIVE assistant message', () => {
    expect(previousAnswerTs(thread)).toBe(T2)
  })
  it('a superseded answer is not the previous one', () => {
    const t = [...thread, { role: 'assistant', content: 'old', ts: '2026-12-20T01:06:00.000Z', superseded_at: '2026-12-20T01:07:00.000Z' }]
    expect(previousAnswerTs(t)).toBe(T2)
  })
  it('a 👎 on an EARLIER answer does not reach this turn', () => {
    expect(pickPreviousAnswerFeedback(thread, [{ message_ts: '2026-12-20T01:00:00+00:00', rating: 'down', reason_code: null, reason: null }])).toBeNull()
  })
  it('matches by instant (+00:00 vs Z); a 👎 beats a 👍 from another person', () => {
    const r = pickPreviousAnswerFeedback(thread, [
      { message_ts: '2026-12-20T01:05:00+00:00', rating: 'up', reason_code: null, reason: null },
      { message_ts: '2026-12-20T01:05:00+00:00', rating: 'down', reason_code: 'not_what_i_asked', reason: ' I meant gross ' },
    ])
    expect(r).toEqual({ rating: 'down', reasonCode: 'not_what_i_asked', reason: 'I meant gross', messageTs: T2 })
  })
})

describe('loadPreviousAnswerFeedback — business-scoped, never fails the turn', () => {
  it('no chat id → no read', async () => {
    expect(await loadPreviousAnswerFeedback('b1', null)).toBeNull()
    expect(fake.calls.length).toBe(0)
  })
  it('no 👎 in the chat → one read, the thread is not read', async () => {
    h.resolver = () => ({ data: [], error: null })
    expect(await loadPreviousAnswerFeedback('b1', CID)).toBeNull()
    expect(fake.calls.map(c => c.table)).toEqual(['aria_message_feedback'])
  })
  it('a 👎 on the previous answer → the fact; both reads carry business_id', async () => {
    h.resolver = c => c.table === 'aria_message_feedback'
      ? { data: [{ message_ts: T2, rating: 'down', reason_code: 'wrong_number', reason: null }], error: null }
      : { data: { messages: thread }, error: null }
    const r = await loadPreviousAnswerFeedback('b1', CID)
    expect(r?.reasonCode).toBe('wrong_number')
    expect(fake.calls.every(c => has(c, 'eq', 'business_id', 'b1'))).toBe(true)
  })
  it('a failed read → null (logged), never a throw', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    h.resolver = () => ({ data: null, error: { message: 'boom' } })
    expect(await loadPreviousAnswerFeedback('b1', CID)).toBeNull()
    expect(err).toHaveBeenCalled()
    err.mockRestore()
  })
})

describe('PROMPT-SITE RAIL — every lane that carries the goal also carries the previous-answer feedback', () => {
  const root = join(__dirname, '..', '..', '..')
  for (const f of ['lib/aria/ask/strategies/main.ts', 'lib/aria/ask/strategies/general.ts', 'lib/aria/ask/strategies/answer-council.ts']) {
    it(f, () => {
      const src = readFileSync(join(root, f), 'utf8')
      const goal = (src.match(/turnGoalFact\(\)/g) ?? []).length
      const fb = (src.match(/turnFeedbackFact\(\)/g) ?? []).length
      expect(goal).toBeGreaterThan(0)
      // ≥: main carries it twice — the full prompt AND the slim data-lookup path (which replaces it).
      expect(fb).toBeGreaterThanOrEqual(goal)
    })
  }
  it('the ask route loads it into the turn scope', () => {
    const src = readFileSync(join(root, 'app/api/aria/ask/route.ts'), 'utf8')
    expect(src).toMatch(/loadPreviousAnswerFeedback\(businessId, p\.conversationId\)/)
    expect(src).toMatch(/setTurnFeedback\(prevFeedback\)/)
  })
})
