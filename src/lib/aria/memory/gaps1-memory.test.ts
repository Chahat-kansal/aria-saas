import { beforeEach, describe, expect, it, vi } from 'vitest'
const calls: Array<{ table: string; op: string; row?: Record<string, unknown>; eq: Record<string, unknown> }> = []
let rows: Record<string, unknown[]> = {}
let gate: Record<string, unknown> = { allowed: true, settings: {} }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (table: string) => {
  const c = { table, op: 'select', eq: {} as Record<string, unknown> } as (typeof calls)[number]; calls.push(c)
  const res = () => ({ data: c.op === 'select' ? rows[table] ?? [] : [{ id: 'new' }], error: null })
  const q: Record<string, unknown> = new Proxy({}, { get: (_t, k: string) => k === 'then' ? (r: (v: unknown) => void) => r(res())
    : k === 'maybeSingle' ? async () => ({ data: res().data[0] ?? null, error: null })
    : (a: unknown, b: unknown) => { if (['insert', 'update', 'upsert', 'delete'].includes(k)) { c.op = k; c.row = a as never } if (k === 'eq') c.eq[a as string] = b; return q } })
  return q
} } }))
vi.mock('@/lib/aria/memory/semantic', () => ({ embeddingColumns: async () => ({}), semanticRecall: async () => [] }))
vi.mock('@/lib/aria/memory/write-gate', async o => ({ ...(await o() as object), memoryWriteGate: async () => gate }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria/providers/anthropic', () => ({ callAnthropic: async () => ({ success: true, raw: JSON.stringify({ summary: 'Talked about milk.', key_decisions: [], key_concerns: [], followup_promised: [] }) }) }))

import { parseMemoryCommand, runMemoryCommand, matchMemories } from './commands'
import { chatOfMode, pastChatsFact, pickPastChats, summaryMode, type PastChat } from './past-chats'
import { applyGoalScope } from './goal-scope'
import { candidateMemories, holdsPrivateNumber } from './import-memories'
import { summariseConversation } from './summarize'

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222'
beforeEach(() => { calls.length = 0; rows = {}; gate = { allowed: true, settings: {} } })

describe('H5 — one summary per chat', () => {
  it('two chats on one day write two different rows', async () => {
    const msgs = Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'we should talk about the milk supplier and the price per litre again today please' }))
    await summariseConversation('biz', msgs, A); await summariseConversation('biz', msgs, B)
    const modes = calls.filter(c => c.op === 'upsert').map(c => c.row!.mode)
    expect(modes).toEqual([summaryMode(A), summaryMode(B)])
    expect(chatOfMode(modes[0] as string)).toBe(A); expect(chatOfMode('ask_aria')).toBeNull()
  })
  const row = (id: string, date: string, summary: string, d: string[] = []): PastChat => ({ conversation_date: date, mode: summaryMode(id), summary, key_decisions: d, followup_promised: [] })
  it('finds the chat about the same thing, never the one we are in, and links it', () => {
    const list = [row(A, '2026-12-20', 'Discussed changing milk supplier to Riverina.', ['switch milk supplier in January']), row(B, '2026-12-21', 'Looked at the Tuesday roster.')]
    const got = pickPastChats(list, 'what did we decide about the milk supplier?', B)
    expect(got.map(g => chatOfMode(g.mode))).toEqual([A])
    expect(pastChatsFact(got, true)).toContain('20/12/2026 [open that chat](/dashboard/ask-aria?c=' + A + ')')
    expect(pickPastChats(list, 'what did we decide about the milk supplier?', A)).toEqual([])
    expect(pickPastChats(list, 'how much milk do I have', null)).toEqual([]) // one shared word is not a match
  })
  it('asked about the past with nothing found, it says so', () => { expect(pastChatsFact([], true)).toContain('did not find it'); expect(pastChatsFact([], false)).toBe('') })
})

describe('H4 — remember / forget', () => {
  it.each([['Remember that we close early on Sundays', 'remember'], ['aria, please remember: Sam is our milk rep', 'remember'], ['forget that Sam is our milk rep', 'forget'], ['forget everything', 'forget_all'], ['what do you remember about my business?', 'list']])('%s', (m, op) => expect(parseMemoryCommand(m)?.op).toBe(op))
  it.each(['remember to order milk', 'remind me to call Sam', 'do you remember what we said?', 'Remember when we changed prices?', 'forget it', 'forget that', 'note the sales for today', 'how do I remember that customers like oat milk?'])('leaves alone: %s', m => expect(parseMemoryCommand(m)).toBeNull())
  it('keeps the owner\'s words and says exactly what was kept', async () => {
    const r = await runMemoryCommand({ op: 'remember', text: 'we close early on Sundays' }, 'biz', A)
    expect(calls.find(c => c.op === 'insert')?.row).toMatchObject({ business_id: 'biz', content: 'We close early on Sundays', source_type: 'owner_stated', source_conversation_id: A })
    expect(r).toContain('We close early on Sundays')
  })
  it('a private chat keeps nothing and says so', async () => {
    gate = { allowed: false, reason: 'incognito_thread' }
    expect(await runMemoryCommand({ op: 'remember', text: 'we close early' }, 'biz', A)).toContain('private chat')
    expect(calls.some(c => c.op === 'insert')).toBe(false)
  })
  it('forgets one clear match, and nothing when several match', async () => {
    rows = { aria_business_memory: [{ id: 'm1', content: 'Sam is our milk rep' }, { id: 'm2', content: 'Milk arrives Tuesday' }] }
    await runMemoryCommand({ op: 'forget', text: 'milk' }, 'biz', A)
    expect(calls.some(c => c.op === 'update')).toBe(false)
    expect(await runMemoryCommand({ op: 'forget', text: 'Sam is our milk rep' }, 'biz', A)).toContain('Forgotten')
    expect(calls.find(c => c.op === 'update')?.eq).toMatchObject({ id: 'm1', business_id: 'biz' })
    expect(matchMemories([{ content: 'Milk arrives Tuesday' }], 'the milk supplier')).toEqual([])
  })
  it('"forget everything" changes nothing from a chat', async () => {
    await runMemoryCommand({ op: 'forget_all' }, 'biz', A); expect(calls).toEqual([])
  })
})

describe('G5 — goal memory stays in its goal', () => {
  const m = (id: string) => ({ id, kind: 'fact', content: id, topic: null, importance: 5 })
  it('another goal\'s never shows, this goal\'s comes first, ordinary ones are everywhere', () => {
    const g = [{ ...m('g1'), goal_id: 'G1' }, { ...m('g2'), goal_id: 'G2' }], all = [m('x'), m('g1'), m('g2')]
    expect(applyGoalScope(all, g, 'G1').map(r => r.id)).toEqual(['g1', 'x'])
    expect(applyGoalScope(all, g, null).map(r => r.id)).toEqual(['x'])
  })
})

describe('H8 — import', () => {
  it('reads bullets, dates, JSON and our own export; drops headings and repeats', () => {
    expect(candidateMemories('## Work\n- Runs a café in Brunswick\n[2026-01-02] - Prefers short answers\nWork:\n* runs a café in Brunswick')).toEqual(['Runs a café in Brunswick', 'Prefers short answers'])
    expect(candidateMemories(JSON.stringify({ memories: [{ content: 'Closes at 3pm' }] }))).toEqual(['Closes at 3pm'])
  })
  it('spots card, account and ID numbers', () => {
    expect(holdsPrivateNumber('Card 4111 1111 1111 1111')).toBe(true); expect(holdsPrivateNumber('BSB 063-000')).toBe(true); expect(holdsPrivateNumber('Opens at 7, 35 seats')).toBe(false)
  })
})
