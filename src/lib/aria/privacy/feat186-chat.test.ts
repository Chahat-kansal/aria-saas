import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

/**
 * FEAT-186 — a chat with memory off (A15), the owner's tags (A18), the owner's own AI limit (P5), and the stored
 * "How I worked it out" (B3). The fake database holds the live schema, so none of this can lean on a column that
 * does not exist. Mutations run: RUN-FEAT-186.md.
 */
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), rpc: async () => ({ data: [], error: null }) } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: (r: Request, c: unknown, b: unknown) => unknown) => (r: Request) => f(r, {}, { businessId: 'b1', userId: 'u1' }), withErrorCapture: (_n: string, f: unknown) => f }))

import { cleanTags, loadChatMarks, markChat, normaliseMarks } from './chat-marks'
import { chatMemoryOff } from './incognito'
import { runInTurnScope, markTurnMemoryOff } from './turn-scope'
import { readPrivacySettings } from './settings'
import { memoryWriteGate } from '@/lib/aria/memory/write-gate'
import { fetchRecentSummaries, recallMemories } from '@/lib/aria/memory/recall'
import { runMemoryCommand } from '@/lib/aria/memory/commands'
import { checkSpendAllowed, spentSinceMidnight } from '@/lib/aria/cost-guard'
import { saveCapabilitySettings, readCapabilitySettings } from '@/lib/aria/capabilities'
import { workOf, withTurnExtras } from '@/lib/aria/ask/pipeline/turn-persistence'
import { storedTurnExtras } from '@/lib/aria/stored-turn-extras'
import { readLimit, spentWords } from '@/lib/aria/daily-limit'
import { PATCH, GET } from '@/app/api/aria/ask/thread/route'

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', OTHER = '33333333-3333-4333-8333-333333333333'
const chat = (id: string, business_id = 'b1') => ({ id, business_id, title: 'T', deleted_at: null, is_incognito: false, goal_id: null, messages: [], pinned_at: null })
beforeEach(() => { h.db = schemaDb({
  aria_conversations: [chat(A), chat(B), chat(OTHER, 'b2')],
  aria_business_memory: [{ business_id: 'b1', kind: 'fact', content: 'Sam is the milk rep', topic: null, importance: 8, confidence: 1, is_active: true, deleted_at: null, sensitivity: 'normal', goal_id: null, created_at: new Date().toISOString() }],
  aria_conversation_summaries: [{ business_id: 'b1', conversation_date: new Date().toISOString().slice(0, 10), mode: 'ask_aria:' + B, summary: 'Talked about milk', key_decisions: [], key_concerns: [], followup_promised: [] }],
  businesses: [{ id: 'b1', user_id: 'u1', name: 'Sip', slug: 'sip', plan: 'pro', subscription_status: 'active', plan_override_by: 'admin' }],
}) })
const patch = (b: unknown) => PATCH(new Request('http://x/api/aria/ask/thread', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }), {} as never) as Promise<Response>

describe('A15 — memory off in one chat', () => {
  it('nothing is remembered from it, in the turn or by the nightly pass; other chats are unchanged', async () => {
    expect((await patch({ id: A, memory_off: true })).status).toBe(200)
    expect(await chatMemoryOff('b1', A)).toBe(true); expect(await chatMemoryOff('b1', B)).toBe(false)
    expect(await memoryWriteGate('b1', A)).toMatchObject({ allowed: false, reason: 'memory_off_chat' })
    expect((await memoryWriteGate('b1', B)).allowed).toBe(true)
    await patch({ id: A, memory_off: false })
    expect((await memoryWriteGate('b1', A)).allowed).toBe(true)
  })
  it('nothing remembered is used in it, and only in it', async () => {
    expect(await recallMemories('b1', 'who is the milk rep')).toHaveLength(1)
    expect(await fetchRecentSummaries('b1')).toHaveLength(1)
    await runInTurnScope(async () => {
      markTurnMemoryOff()
      expect((await readPrivacySettings('b1')).memoryEnabled).toBe(false)
      expect(await recallMemories('b1', 'who is the milk rep')).toEqual([])
      expect(await fetchRecentSummaries('b1')).toEqual([])
      expect(await runMemoryCommand({ op: 'remember', text: 'we close early' }, 'b1', null)).toContain('Memory is off for this chat')
    })
    expect((await readPrivacySettings('b1')).memoryEnabled).toBe(true)
  })
  it('memory paused for the whole business also stays out of the advisers’ recent summaries', async () => {
    h.db.tables.aria_privacy_settings = [{ business_id: 'b1', memory_enabled: false, memory_paused_at: new Date().toISOString(), memory_sensitive_opt_in: false, incognito_retention_days: 30 }]
    expect(await fetchRecentSummaries('b1')).toEqual([])
  })
  it('marks that cannot be read: nothing is kept and memory stays out', async () => {
    h.db.fail['agent_settings:select'] = 'down'
    expect(await chatMemoryOff('b1', A)).toBe(true)
    expect((await memoryWriteGate('b1', A)).allowed).toBe(false)
  })
})

describe('A18 — the owner’s tags', () => {
  it('cleans what was typed', () => { expect(cleanTags(' #Catering, catering ,, Christmas  party,a,b,c,d ')).toEqual(['catering', 'christmas party', 'a', 'b', 'c']) })
  it('saves, reads back, removes, and keeps the memory switch', async () => {
    await markChat('b1', A, { memoryOff: true })
    const r = await (await patch({ id: A, tags: ['Catering', '#xmas'] })).json()
    expect(r.thread).toMatchObject({ id: A, tags: ['catering', 'xmas'], memory_off: true })
    const g = await (await (GET as (q: Request) => Promise<Response>)(new Request('http://x/?id=' + A))).json()
    expect(g).toEqual({ tags: ['catering', 'xmas'], memory_off: true })
    await patch({ id: A, tags: [] })
    expect(await loadChatMarks('b1')).toEqual({ off: [A], tags: {} })
  })
  it('another business’s chat cannot be marked or read', async () => {
    expect((await patch({ id: OTHER, tags: ['x'], memory_off: true })).status).toBe(404)
    expect(h.db.tables.agent_settings ?? []).toEqual([])
    expect((await (GET as (q: Request) => Promise<Response>)(new Request('http://x/?id=' + OTHER))).status).toBe(404)
  })
  it('a full list refuses rather than forgetting an older promise', async () => {
    const ids = Array.from({ length: 2000 }, (_, i) => '00000000-0000-4000-8000-' + String(i).padStart(12, '0'))
    h.db.tables.agent_settings = [{ business_id: 'b1', agent_type: 'chat_marks', enabled: false, config: { off: ids, tags: {} }, updated_at: 'x' }]
    expect(await markChat('b1', A, { memoryOff: true })).toMatchObject({ ok: false })
    expect((await loadChatMarks('b1')).off).toHaveLength(2000)
  })
  it('odd stored shapes are dropped', () => { expect(normaliseMarks({ off: ['no', A, A, 4], tags: { [A]: 'x', nope: ['y'], [B]: [''] } })).toEqual({ off: [A], tags: { [A]: ['x'] } }) })
})

describe('P5 — the owner’s daily limit', () => {
  const call = (o: Record<string, unknown> = {}) => ({ business_id: 'b1', agent_key: 'ask_aria', provider: 'anthropic', role: 'chat', model_id: 'claude-haiku-5-5', input_tokens: 40_000, output_tokens: 2_000, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd_cents: 0, success: true, created_at: new Date().toISOString(), ...o })
  it('counts half-cent questions that the whole-cent total records as nothing', async () => {
    h.db.tables.aria_ai_calls = Array.from({ length: 30 }, () => call())
    expect(await spentSinceMidnight('b1')).toBeCloseTo(15, 5)
    h.db.tables.aria_ai_calls.push(call({ model_id: 'who-knows', cost_usd_cents: 7 }))
    expect(await spentSinceMidnight('b1')).toBeCloseTo(22, 5)
  })
  it('stops at the owner’s figure, says whose limit it is, and leaves a business with none alone', async () => {
    h.db.tables.aria_ai_calls = Array.from({ length: 30 }, () => call())
    expect((await checkSpendAllowed('b1', 'chat', 2)).allowed).toBe(true)
    await saveCapabilitySettings('b1', { daily_cap_cents: 15 })
    const v = await checkSpendAllowed('b1', 'chat', 2)
    expect(v).toMatchObject({ allowed: false, owner_limit: true, daily_limit_cents: 15 }); expect(v.reason).toContain('You set a limit of US$0.15')
    await saveCapabilitySettings('b1', { capabilities: { voice: false } })
    expect((await readCapabilitySettings('b1')).daily_cap_cents).toBe(15) // another switch never clears it
    await saveCapabilitySettings('b1', { daily_cap_cents: 16 }); expect((await checkSpendAllowed('b1', 'chat', 2)).allowed).toBe(true)
    await saveCapabilitySettings('b1', { daily_cap_cents: null }); expect((await readCapabilitySettings('b1')).daily_cap_cents).toBeNull()
  })
  it('yesterday does not count', async () => {
    h.db.tables.aria_ai_calls = [call({ created_at: new Date(Date.now() - 30 * 3_600_000).toISOString() })]
    expect(await spentSinceMidnight('b1')).toBe(0)
  })
  it('reads what the owner types', () => {
    expect(readLimit('1.50')).toEqual({ cents: 150 }); expect(readLimit(' US$2 ')).toEqual({ cents: 200 })
    for (const bad of ['', '0.05', '51', '1.555', 'lots', '-1']) expect(readLimit(bad), bad).toHaveProperty('error')
    expect(spentWords(null)).toBe('unknown'); expect(spentWords(0.4)).toBe('under US$0.01'); expect(spentWords(0)).toBe('US$0.00')
  })
})

describe('B3 — how it was worked out survives a reopen', () => {
  it('is stored with this answer and read back whole; an answer that looked nothing up stores none', () => {
    const start = '2026-12-24T00:00:00.000Z', w = workOf({ toolCalls: [{ name: 'query_sales', ms: 812.4 }] as never, usedCouncil: false }, start, Date.parse(start) + 6_240)
    expect(w).toEqual({ secs: 6.2, tools: [{ name: 'query_sales', ms: 812 }], council: false, figures: 0 })
    expect(workOf({ toolCalls: [], usedCouncil: false }, start)).toBeNull()
    const stored = withTurnExtras([{ role: 'assistant', content: 'a', ts: '2026-12-24T00:00:05.000Z' }], { work: w! }, start)!
    expect(storedTurnExtras(stored.messages[0] as never)).toEqual({ work: w })
    expect(storedTurnExtras({ work: { secs: 'x', tools: [] } })).toEqual({})
  })
})
