import { describe, it, expect } from 'vitest'
import { parseFeedback, findRatedAnswer, questionBefore, excerpt, MAX_FEEDBACK_REASON } from './feedback'
import { answerTsOf } from './answer-stamp'
import { ratingsByTs } from './feedback-client'

const CID = '0b6f8d3e-1c2a-4b5c-9d8e-7f6a5b4c3d2e'
const TS = '2026-12-20T09:15:00.123Z'

describe('PARITY-FEAT-1 P1 · parseFeedback mirrors the table CHECKs', () => {
  it('accepts a plain thumbs-up', () => {
    const r = parseFeedback({ conversation_id: CID, message_ts: TS, rating: 'up' })
    expect(r).toEqual({ ok: true, value: { conversationId: CID, messageTs: TS, rating: 'up', reasonCode: null, reason: null } })
  })
  it('accepts a down-vote with a reason code and note', () => {
    const r = parseFeedback({ conversation_id: CID, message_ts: TS, rating: 'down', reason_code: 'wrong_number', reason: ' waste was last week ' })
    expect(r.ok && r.value).toMatchObject({ rating: 'down', reasonCode: 'wrong_number', reason: 'waste was last week' })
  })
  it('drops a reason code on a thumbs-up (aria_message_feedback_reason_only_on_down)', () => {
    const r = parseFeedback({ conversation_id: CID, message_ts: TS, rating: 'up', reason_code: 'wrong_advice' })
    expect(r.ok && r.value.reasonCode).toBeNull()
  })
  it('refuses an unknown reason code, a bad rating, a non-uuid thread and a bad stamp', () => {
    expect(parseFeedback({ conversation_id: CID, message_ts: TS, rating: 'down', reason_code: 'rude' }).ok).toBe(false)
    expect(parseFeedback({ conversation_id: CID, message_ts: TS, rating: 'meh' }).ok).toBe(false)
    expect(parseFeedback({ conversation_id: 'abc', message_ts: TS, rating: 'up' }).ok).toBe(false)
    expect(parseFeedback({ conversation_id: CID, message_ts: 'yesterday', rating: 'up' }).ok).toBe(false)
    expect(parseFeedback(null).ok).toBe(false)
  })
  it('refuses (never truncates) a note over 500 characters', () => {
    expect(parseFeedback({ conversation_id: CID, message_ts: TS, rating: 'down', reason: 'x'.repeat(MAX_FEEDBACK_REASON) }).ok).toBe(true)
    expect(parseFeedback({ conversation_id: CID, message_ts: TS, rating: 'down', reason: 'x'.repeat(MAX_FEEDBACK_REASON + 1) }).ok).toBe(false)
  })
})

describe('PARITY-FEAT-1 P1 · which stored message is rated', () => {
  const msgs = [
    { role: 'user', content: 'how was waste?', ts: '2026-12-20T09:14:59.000Z' },
    { role: 'assistant', content: 'old answer', ts: '2026-12-20T09:15:00.000Z', superseded_at: 'x' },
    { role: 'assistant', content: 'Waste was $40 [DELIVERABLE:abc]', ts: TS },
  ]
  it('finds the assistant answer by instant (Z and +00:00 spellings are the same answer)', () => {
    expect(findRatedAnswer(msgs, TS)?.content).toContain('Waste was')
    expect(findRatedAnswer(msgs, '2026-12-20T09:15:00.123+00:00')?.content).toContain('Waste was')
  })
  it('a superseded version is still rateable; a user message never is', () => {
    expect(findRatedAnswer(msgs, '2026-12-20T09:15:00.000Z')?.content).toBe('old answer')
    expect(findRatedAnswer(msgs, '2026-12-20T09:14:59.000Z')).toBeNull()
    expect(findRatedAnswer(msgs, '2026-12-20T10:00:00.000Z')).toBeNull()
  })
  it('the backlog gets the question and a sentinel-free excerpt', () => {
    const a = findRatedAnswer(msgs, TS)!
    expect(questionBefore(msgs, a)).toBe('how was waste?')
    expect(excerpt(a.content)).toBe('Waste was $40')
    expect(excerpt('a'.repeat(300), 10)).toHaveLength(10)
  })
})

describe('PARITY-FEAT-1 P1 · answerTsOf — this turn’s stored answer, never the previous one', () => {
  const started = '2026-12-20T09:15:00.000Z'
  it('returns the last live assistant stamp at/after the turn start', () => {
    expect(answerTsOf([{ role: 'user', content: 'q', ts: started }, { role: 'assistant', content: 'a', ts: TS }], started)).toBe(TS)
  })
  it('skips superseded answers', () => {
    expect(answerTsOf([
      { role: 'assistant', content: 'a', ts: TS },
      { role: 'assistant', content: 'b', ts: '2026-12-20T09:16:00.000Z', superseded_at: 'y' },
    ], started)).toBe(TS)
  })
  it('a turn that stored nothing gets no stamp (the older answer is not borrowed)', () => {
    expect(answerTsOf([{ role: 'assistant', content: 'prev', ts: '2026-12-20T09:00:00.000Z' }], started)).toBeNull()
    expect(answerTsOf(null, started)).toBeNull()
  })
})

describe('PARITY-FEAT-1 P1 · ratingsByTs keys by instant', () => {
  it('matches a Postgres +00:00 stamp to the stored Z stamp', () => {
    const m = ratingsByTs([{ message_ts: '2026-12-20T09:15:00.123+00:00', rating: 'down', reason_code: 'wrong_number', reason: null }, { message_ts: 'bad', rating: 'up' }])
    expect(m[String(Date.parse(TS))]).toEqual({ rating: 'down', reason_code: 'wrong_number', reason: null })
    expect(Object.keys(m)).toHaveLength(1)
  })
})
