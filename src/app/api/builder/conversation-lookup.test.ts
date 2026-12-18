import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 C2 — builder: an unknown/foreign conversation answers 404 (was .single() + silent
// empty history), a failed lookup or insert answers 500, and a failed save is reported on the stream.
// MUTATION CHECK: drop the `if (!data) return ... 404` line in route.ts and the first test goes red.

// Minimal chainable Supabase fake: every builder method chains; awaiting (or .single/.maybeSingle)
// resolves to `resolve(table, ops)`. Records every op so a test can see what was written.
type R = { data: unknown; error: { message: string; code?: string } | null }
const calls: { table: string; ops: string[] }[] = []
let resolve: (table: string, ops: string[]) => R = () => ({ data: null, error: null })
function q(table: string) {
  const ops: string[] = []
  calls.push({ table, ops })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(resolve(table, ops)).then(a, b)
      return () => {
        ops.push(String(k))
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(resolve(table, ops))
        return p
      }
    },
  })
  return p
}
const fakeClient = {
  from: (t: string) => q(t),
  auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'owner@aria.test' } }, error: null }) },
}
const writeOp = (ops: string[]) => ops.find((o) => ['update', 'delete', 'insert', 'upsert'].includes(o))

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = {
      stream: () => (async function* () {
        yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi' } }
      })(),
    }
  },
}))

const post = async (body: Record<string, unknown>) => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/builder', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}
beforeEach(() => { calls.length = 0 })

describe('POST /api/builder', () => {
  it('a conversation that is not found answers 404 and writes nothing', async () => {
    resolve = () => ({ data: null, error: null })
    const res = await post({ message: 'make a page', conversationId: 'c-missing' })
    expect(res.status).toBe(404)
    expect(calls.some((c) => writeOp(c.ops))).toBe(false)
  })
  it('a failed conversation lookup answers 500', async () => {
    resolve = () => ({ data: null, error: { message: 'read failed' } })
    const res = await post({ message: 'make a page', conversationId: 'c1' })
    expect(res.status).toBe(500)
  })
  it('a failed conversation insert answers 500', async () => {
    resolve = (_t, ops) => (writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: null, error: null })
    const res = await post({ message: 'make a page' })
    expect(res.status).toBe(500)
  })
  it('a failed save is reported on the stream', async () => {
    resolve = (_t, ops) => (ops.includes('update') ? { data: null, error: { message: 'save failed' } }
      : ops.includes('insert') ? { data: { id: 'c-new' }, error: null } : { data: null, error: null })
    const res = await post({ message: 'make a page' })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('Reply not saved: save failed')
  })
  it('an owned conversation streams and saves', async () => {
    resolve = (_t, ops) => (writeOp(ops) ? { data: null, error: null } : { data: { messages: [] }, error: null })
    const res = await post({ message: 'make a page', conversationId: 'c1' })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('"done":true')
    expect(text).not.toContain('error')
  })
})
