import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeRecordingSupabase, has, writeOf, type Call, type Result } from '@/lib/aria/test-fakes/recording-supabase'

/**
 * PARITY-FEAT-1 P1 — the feedback route. What matters: the thread is read THROUGH the business door,
 * a rating for a message that is not an answer in that thread is refused, the stored stamp (not the
 * client's spelling) is the key, a failed write is a 500 (never ok:true), and the backlog never lists
 * an incognito chat.
 * MUTATION CHECK (recorded in RUN-PARITY-FEAT-1.md): drop `.eq('is_incognito', false)` from the
 * backlog read → "backlog excludes incognito" goes red; drop the findRatedAnswer 404 → "refuses a
 * stamp that is not an answer" goes red.
 */
let resolver: (c: Call) => Result = () => ({ data: null, error: null })
const fake = makeRecordingSupabase(c => resolver(c))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake.client }))
// FEEDBACK-LEARN-1 P2 — the POST now hands a 👎 to the rule proposer after responding; recorded here,
// never run (its own tests are in lib/aria/feedback/rule-proposals.test.ts).
const proposer = vi.hoisted(() => ({ calls: [] as string[] }))
vi.mock('@/lib/aria/feedback/rule-proposals', () => ({ proposeRulesFromFeedback: async (b: string) => { proposer.calls.push(b); return { proposed: 0 } } }))
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { void p } }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fake.client, userId: 'u1', businessId: 'b1' }),
}))

const CID = '0b6f8d3e-1c2a-4b5c-9d8e-7f6a5b4c3d2e'
const TS = '2026-12-20T09:15:00.123Z'
const THREAD = { id: CID, messages: [{ role: 'user', content: 'how was waste?', ts: '2026-12-20T09:15:00.000Z' }, { role: 'assistant', content: 'Waste was $40', ts: TS }] }

const post = async (body: unknown) => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/aria/ask/feedback', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}
const get = async (qs: string) => {
  const { GET } = await import('./route')
  return (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/aria/ask/feedback?' + qs))
}
beforeEach(() => { fake.calls.length = 0 })

describe('POST /api/aria/ask/feedback', () => {
  it('saves a down-vote with its reason, keyed on the stored stamp, inside the business door', async () => {
    resolver = c => c.table === 'aria_conversations' ? { data: THREAD, error: null } : { data: { id: 'f1', rating: 'down' }, error: null }
    const res = await post({ conversation_id: CID, message_ts: '2026-12-20T09:15:00.123+00:00', rating: 'down', reason_code: 'wrong_number', reason: 'last week' })
    expect(res.status).toBe(200)
    const conv = fake.calls.find(c => c.table === 'aria_conversations')!
    expect(has(conv, 'eq', 'business_id', 'b1')).toBe(true)
    expect(has(conv, 'is', 'deleted_at', null)).toBe(true)
    const w = writeOf(fake.calls.find(c => c.table === 'aria_message_feedback')!)!
    expect(w.name).toBe('upsert')
    expect(w.args[0]).toMatchObject({ business_id: 'b1', user_id: 'u1', conversation_id: CID, message_ts: TS, rating: 'down', reason_code: 'wrong_number', reason: 'last week' })
    expect(w.args[1]).toEqual({ onConflict: 'conversation_id,message_ts,user_id' })
  })
  it('refuses a stamp that is not an answer in the thread (404, nothing written)', async () => {
    resolver = c => c.table === 'aria_conversations' ? { data: THREAD, error: null } : { data: null, error: null }
    const res = await post({ conversation_id: CID, message_ts: '2026-12-20T09:15:00.000Z', rating: 'up' })
    expect(res.status).toBe(404)
    expect(fake.calls.some(c => c.table === 'aria_message_feedback')).toBe(false)
  })
  it('another business’s thread is not found', async () => {
    resolver = () => ({ data: null, error: null })
    expect((await post({ conversation_id: CID, message_ts: TS, rating: 'up' })).status).toBe(404)
  })
  it('a failed save is a 500, never ok', async () => {
    resolver = c => c.table === 'aria_conversations' ? { data: THREAD, error: null } : { data: null, error: { message: 'boom' } }
    const res = await post({ conversation_id: CID, message_ts: TS, rating: 'up' })
    expect(res.status).toBe(500)
  })
  it('a bad body is a 400 with a reason', async () => {
    const res = await post({ conversation_id: CID, message_ts: TS, rating: 'sideways' })
    expect(res.status).toBe(400)
  })
  // FEEDBACK-LEARN-1 P2 — which saves hand the business to the rule proposer.
  it('a saved 👎 in an ordinary chat asks for rule proposals; a 👍 and a private chat do not', async () => {
    proposer.calls.length = 0
    resolver = c => c.table === 'aria_conversations' ? { data: THREAD, error: null } : { data: { id: 'f1', rating: 'down' }, error: null }
    await post({ conversation_id: CID, message_ts: TS, rating: 'down' })
    expect(proposer.calls).toEqual(['b1'])
    await post({ conversation_id: CID, message_ts: TS, rating: 'up' })
    expect(proposer.calls).toEqual(['b1'])
    resolver = c => c.table === 'aria_conversations' ? { data: { ...THREAD, is_incognito: true }, error: null } : { data: { id: 'f1', rating: 'down' }, error: null }
    await post({ conversation_id: CID, message_ts: TS, rating: 'down' })
    expect(proposer.calls).toEqual(['b1'])
  })
  it('a failed save never asks for proposals', async () => {
    proposer.calls.length = 0
    resolver = c => c.table === 'aria_conversations' ? { data: THREAD, error: null } : { data: null, error: { message: 'boom' } }
    await post({ conversation_id: CID, message_ts: TS, rating: 'down' })
    expect(proposer.calls).toEqual([])
  })
})

describe('GET /api/aria/ask/feedback', () => {
  it('backlog: down-votes only, incognito and deleted threads excluded, question + excerpt attached', async () => {
    resolver = c => {
      if (c.table === 'aria_message_feedback' && has(c, 'eq', 'rating', 'down')) {
        return { data: [
          { id: 'f1', conversation_id: CID, message_ts: TS, reason_code: 'wrong_number', reason: 'x', created_at: TS, updated_at: TS },
          { id: 'f2', conversation_id: 'private-thread', message_ts: TS, reason_code: null, reason: null, created_at: TS, updated_at: TS },
        ], error: null }
      }
      if (c.table === 'aria_message_feedback') return { data: null, error: null, count: 3 }
      return { data: [{ ...THREAD, title: 'Waste' }], error: null }
    }
    const res = await get('backlog=1')
    const j = await res.json()
    expect(res.status).toBe(200)
    const conv = fake.calls.find(c => c.table === 'aria_conversations')!
    expect(has(conv, 'eq', 'is_incognito', false)).toBe(true)
    expect(has(conv, 'eq', 'business_id', 'b1')).toBe(true)
    expect(j.items).toHaveLength(1)
    expect(j.items[0]).toMatchObject({ id: 'f1', question: 'how was waste?', answer: 'Waste was $40', thread_title: 'Waste' })
    expect(j.up_count).toBe(3)
  })
  it('backlog: a failed up-count is unknown (null), never 0', async () => {
    resolver = c => (c.table === 'aria_message_feedback' && has(c, 'eq', 'rating', 'up')) ? { data: null, error: { message: 'x' } } : { data: [], error: null }
    const j = await (await get('backlog=1')).json()
    expect(j.up_count).toBeNull()
  })
  it('thread ratings are this owner’s, in this business', async () => {
    resolver = () => ({ data: [{ message_ts: TS, rating: 'up' }], error: null })
    const j = await (await get('conversation_id=' + CID)).json()
    const c = fake.calls[0]!
    expect(has(c, 'eq', 'business_id', 'b1') && has(c, 'eq', 'user_id', 'u1')).toBe(true)
    expect(j.feedback).toHaveLength(1)
  })
})
