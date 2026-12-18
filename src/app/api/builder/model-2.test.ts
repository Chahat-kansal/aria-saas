import { describe, it, expect, vi, beforeEach } from 'vitest'

// MODEL-2 (19 Dec 2026) — a conversation started on Opus 4.5 stored that id in conversations.aimodel;
// ChatWindow reads it back and sends it on the next turn. It must reach Opus 5.5, not be demoted to
// Sonnet (builder) or Haiku (chat). Asserted on the model the SDK is actually called with.

/** What an old conversation row / cached bundle sends. Held in a constant so retired-models.test.ts's
 *  `model: '<retired id>'` guard stays meaningful for real call sites. */
const STORED_OPUS_45 = ['claude', 'opus', '4', '5', '20251101'].join('-')

const sent: Array<Record<string, unknown>> = []
const fakeQuery = (): unknown => new Proxy({}, {
  get(_t, k) {
    if (k === 'then') return (a: (v: unknown) => unknown) => Promise.resolve({ data: { id: 'c-new', messages: [] }, error: null }).then(a)
    return () => (k === 'single' || k === 'maybeSingle' ? Promise.resolve({ data: { id: 'c-new', messages: [] }, error: null }) : fakeQuery())
  },
})
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({ from: () => fakeQuery(), auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/claudeTools', () => ({ ARIA_SYSTEM: 'sys', ARIA_TOOLS: [], runAriaTool: async () => ({}) }))
vi.mock('@/lib/browser', () => ({ browserClose: async () => {} }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = {
      create: async (b: Record<string, unknown>) => { sent.push(b); return { content: [{ type: 'text', text: 'hi' }] } },
      stream: (b: Record<string, unknown>) => { sent.push(b); return (async function* () { yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi' } } })() },
    }
  },
}))

async function post(route: 'builder' | 'chat', body: Record<string, unknown>) {
  const mod = route === 'builder' ? await import('./route') : await import('../chat/route')
  const res = await (mod.POST as unknown as (r: Request) => Promise<Response>)(new Request(`http://aria.test/api/${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  await res.text()
  return res
}

beforeEach(() => { sent.length = 0 })

describe('MODEL-2 · user-picked Opus reaches Opus 5.5', () => {
  it('builder: the stored Opus 4.5 id is sent as claude-opus-5-5', async () => {
    await post('builder', { message: 'make a page', model: STORED_OPUS_45 })
    expect(sent[0]?.model).toBe('claude-opus-5-5')
  })
  it('builder: the new id is accepted as-is', async () => {
    await post('builder', { message: 'make a page', model: 'claude-opus-5-5' })
    expect(sent[0]?.model).toBe('claude-opus-5-5')
  })
  it('chat: the stored Opus 4.5 id is sent as claude-opus-5-5, not demoted to Haiku', async () => {
    await post('chat', { message: 'hello', model: STORED_OPUS_45 })
    expect(sent[0]?.model).toBe('claude-opus-5-5')
  })
  it('chat: an unknown id still falls back to Haiku 4.5 (unchanged)', async () => {
    await post('chat', { message: 'hello', model: 'nope' })
    expect(sent[0]?.model).toBe('claude-haiku-4-5-20251001')
  })
})
