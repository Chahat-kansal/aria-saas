import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 A7 — SSRF: image_url (and every redirect hop) must pass the shared url-guard
// before the server fetches it.
// MUTATION CHECK: remove the guardUrl checks and the tests go red (the private URL gets fetched).
type R = { data: unknown; error: { message: string; code?: string } | null }
type Call = { table: string; ops: [string, unknown[]][] }
const calls: Call[] = []
let resolve: (c: Call) => R = () => ({ data: null, error: null })
function q(table: string) {
  const c: Call = { table, ops: [] }
  calls.push(c)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(resolve(c)).then(a, b)
      return (...args: unknown[]) => {
        c.ops.push([String(k), args])
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(resolve(c))
        return p
      }
    },
  })
  return p
}
const fakeClient = {
  from: (t: string) => q(t),
  auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
}
const has = (c: Call, op: string) => c.ops.some((o) => o[0] === op)
const opArgs = (c: Call, op: string) => c.ops.find((o) => o[0] === op)?.[1]
const eqVal = (c: Call, col: string) => c.ops.find((o) => o[0] === 'eq' && o[1][0] === col)?.[1][1]
// Which shop this is has its own tests (src/lib/auth/shop-wall.test.ts).
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1', userCanUseBusiness: async () => true }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
// STUDIO-SPEND-GATE — these tests are about the URL guard, so the business is unlocked here. The lock has its own tests.
vi.mock('@/lib/community/resolveOwnerBusinessId', () => ({ resolveOwnerBusinessId: async () => 'b1' }))
vi.mock('@/lib/studio/paid-media-gate', () => ({ requireStudioVideo: async () => null, isStudioVideoUnlocked: async () => true }))

vi.mock('@vercel/blob', () => ({ put: async () => ({ url: 'https://blob.example/v.mp4' }) }))
const fetched: string[] = []
let redirectTo: string | null = null
beforeEach(() => {
  calls.length = 0
  fetched.length = 0
  redirectTo = null
  process.env.GEMINI_API_KEY = 'test-key'
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(String(url))
    if (String(url).includes('generativelanguage')) return new Response(JSON.stringify({ name: 'op/1' }), { status: 200 })
    if (redirectTo) return new Response(null, { status: 302, headers: { location: redirectTo } })
    return new Response('img', { status: 200, headers: { 'content-type': 'image/png' } })
  })
})
const post = async (image_url: string) => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/studio/generate-video', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'p', image_url }),
  }))
}

describe('POST /api/studio/generate-video image_url', () => {
  it('refuses a private/metadata image_url without fetching it', async () => {
    const res = await post('http://169.254.169.254/latest/meta-data')
    expect(res.status).toBe(400)
    expect(fetched).toHaveLength(0)
  })
  it('does not follow a redirect into private space', async () => {
    redirectTo = 'http://127.0.0.1/secret'
    const res = await post('https://images.example.com/a.png')
    expect(res.status).toBe(200)
    expect(fetched.some((u) => u.includes('127.0.0.1'))).toBe(false)
  })
  it('still fetches a public image', async () => {
    const res = await post('https://images.example.com/a.png')
    expect(res.status).toBe(200)
    expect(fetched[0]).toBe('https://images.example.com/a.png')
  })
})

// LIVE-REPAIR-4 follow-up — GET: the aria_studio_assets insert error is checked (not swallowed),
// and uses maybeSingle. The video is still returned so the owner does not lose it.
// MUTATION CHECK: drop the `if (insertErr) {...}` block and the first test goes red.
describe('GET /api/studio/generate-video library insert', () => {
  const poll = async () => {
    vi.stubGlobal('fetch', async (url: string) => String(url).includes('/op/1')
      ? new Response(JSON.stringify({ done: true, response: { generateVideoResponse: { generatedSamples: [{ video: { uri: 'https://g/v' } }] } } }), { status: 200 })
      : new Response('mp4', { status: 200 }))
    const { GET } = await import('./route')
    return (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/studio/generate-video?job_id=op/1'))
  }
  it('reports a failed library insert instead of swallowing it', async () => {
    resolve = (c) => c.table === 'user_active_business' ? { data: { business_id: 'b1' }, error: null }
      : c.table === 'aria_studio_assets' ? { data: null, error: { message: 'boom' } } : { data: null, error: null }
    const body = await (await poll()).json()
    expect(body.status).toBe('completed')
    expect(body.url).toBe('https://blob.example/v.mp4')
    expect(body.library_error).toBe('boom')
  })
  it('returns the saved asset when the insert works (maybeSingle)', async () => {
    resolve = (c) => c.table === 'user_active_business' ? { data: { business_id: 'b1' }, error: null }
      : c.table === 'aria_studio_assets' ? { data: { id: 'a1' }, error: null } : { data: null, error: null }
    const body = await (await poll()).json()
    expect(body.asset).toEqual({ id: 'a1' })
    expect(calls.some((c) => c.table === 'aria_studio_assets' && has(c, 'maybeSingle'))).toBe(true)
  })
})
