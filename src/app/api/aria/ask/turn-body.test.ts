import { describe, it, expect, vi, beforeEach } from 'vitest'

// M21 ZOD-BOUNDARY phase 3 — the Ask Aria turn body and the thread route, exercised through the
// real route modules with only their far side replaced.
//
// The first test is the one that matters: every client sends `conversation_id: null` on the first
// message of a thread. A schema that said "optional string" would have refused every new
// conversation while every gate stayed green.
//
// MUTATION CHECK: in src/app/api/aria/ask/route.ts change `conversation_id: z.string().nullish()`
// to `.optional()` and "the first message of a thread" goes red. In thread/route.ts put the raw
// `await req.json().catch(() => ({}))` back and "refuses a pin that is not a boolean" goes red.

const admin = { from: vi.fn() }

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: admin }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withBusinessContext: (_name: string, fn: unknown) => fn,
  withErrorCapture: (_name: string, fn: unknown) => fn,
}))
// The turn pipeline is replaced by "run the parse and hand back what it produced".
vi.mock('@/lib/aria/ask/pipeline/run-turn', () => ({
  runTurn: async (env: { req: Request }, opts: { parse: (r: Request) => Promise<unknown> }) => opts.parse(env.req),
}))
vi.mock('@/lib/aria/ask/strategies', () => ({ STRATEGIES: {} }))
vi.mock('@/lib/aria/ask/pipeline/admission', () => ({
  admitBeforeParse: vi.fn(), admitBadRequest: vi.fn(), admitSpend: vi.fn(),
}))
vi.mock('@/lib/aria/ask/strategies/save-plan', () => ({ savePlanGate: vi.fn() }))
vi.mock('@/lib/aria/ask/pipeline/turn-record', () => ({ recordTurn: vi.fn() }))

type Parsed = {
  message: string; conversationId: string | null; clientMessages: unknown[]
  noticeRef: unknown; branchIntent: { mode: string; editLiveIndex?: number }
}

function json(body: unknown, method = 'POST'): Request {
  return new Request('http://aria.test/api/x', {
    method,
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

const biz = { supabase: {}, userId: 'u1', businessId: 'b1' }

async function parseTurn(body: unknown): Promise<Parsed> {
  const { POST } = await import('./route')
  const call = POST as unknown as (r: Request, c: unknown, b: unknown) => Promise<Parsed>
  return call(json(body), {}, biz)
}

beforeEach(() => {
  admin.from.mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('POST /api/aria/ask — the turn body', () => {
  it('the first message of a thread (conversation_id: null) is a turn', async () => {
    const p = await parseTurn({ message: '  how was today?  ', conversation_id: null })
    expect(p.message).toBe('how was today?')
    expect(p.conversationId).toBeNull()
    expect(p.branchIntent).toEqual({ mode: 'append' })
  })

  it('the floating panel body (history + a field the route does not read) is a turn', async () => {
    const p = await parseTurn({
      message: 'and yesterday?',
      conversation_id: 'c-1',
      messages: [{ role: 'user', content: 'how was today?' }, { role: 'assistant', content: 'Quiet.' }],
      page_context: { route: '/dashboard', page_name: 'Dashboard' },
    })
    expect(p.message).toBe('and yesterday?')
    expect(p.conversationId).toBe('c-1')
    expect(p.clientMessages).toHaveLength(2)
  })

  it('regenerate and edit-and-rerun still say how the turn joins the thread', async () => {
    expect((await parseTurn({ message: 'x', regenerate: true })).branchIntent).toEqual({ mode: 'regenerate' })
    expect((await parseTurn({ message: 'x', edit_live_index: 2 })).branchIntent)
      .toEqual({ mode: 'edit', editLiveIndex: 2 })
  })

  it('a notice click keeps its reference only when the id and source are valid', async () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
    expect((await parseTurn({ message: 'x', notice_ref: { id, source: 'aria_action' } })).noticeRef)
      .toEqual({ id, source: 'aria_action' })
    expect((await parseTurn({ message: 'x', notice_ref: { id: 'nope', source: 'aria_action' } })).noticeRef)
      .toBeNull()
  })

  it('a message that is not text becomes an empty turn — the bad-request gate answers it', async () => {
    const p = await parseTurn({ message: { $ne: '' }, conversation_id: null })
    expect(p.message).toBe('')
    expect(console.warn).toHaveBeenCalledWith('[aria/ask] body refused:', 'message')
  })

  it('a body that is not JSON becomes an empty turn instead of a crash', async () => {
    const p = await parseTurn('not json')
    expect(p.message).toBe('')
    expect(console.warn).toHaveBeenCalledWith('[aria/ask] body refused:', 'not JSON')
  })
})

describe('PATCH /api/aria/ask/thread', () => {
  async function patch(body: unknown): Promise<Response> {
    const { PATCH } = await import('./thread/route')
    const call = PATCH as unknown as (r: Request, c: unknown, b: unknown) => Promise<Response>
    return call(json(body, 'PATCH'), {}, biz)
  }

  it('refuses a pin that is not a boolean, before the database is touched', async () => {
    const res = await patch({ id: 't-1', pinned: 'yes' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Invalid request')
    expect(admin.from).not.toHaveBeenCalled()
  })

  it("keeps the handler's own message for a missing id", async () => {
    const res = await patch({ pinned: true })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('id required')
  })

  it('a real pin still reaches the update, scoped to the business', async () => {
    const eqs: Array<[string, unknown]> = []
    const chain: Record<string, unknown> = {}
    Object.assign(chain, {
      update: vi.fn(() => chain),
      eq: vi.fn((c: string, v: unknown) => { eqs.push([c, v]); return chain }),
      is: vi.fn(() => chain),
      select: vi.fn(() => chain),
      maybeSingle: vi.fn(async () => ({ data: { id: 't-1', title: 'T', pinned_at: 'now', title_edited_at: null }, error: null })),
    })
    admin.from.mockReturnValue(chain)
    const res = await patch({ id: 't-1', pinned: true })
    expect(res.status).toBe(200)
    expect(eqs).toEqual([['id', 't-1'], ['business_id', 'b1']])
  })
})
