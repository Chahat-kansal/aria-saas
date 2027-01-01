import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 (A9 follow-up) — the cron/Bearer path read the post through the cookie (anon-key)
// client. A cron or internal call has no session, so RLS hid every row and the route answered 404
// for every post: cron/publish-scheduled and bulk-approve's publish_now never published anything.
// The cron path now uses supabaseAdmin, and its writes are scoped by the post's own business_id.
// The cookie path still uses the session client.
//
// MUTATION CHECK: on the cron path, put back `await supabase.from('social_posts')...` (the session
// client) in place of supabaseAdmin. The first test then goes red: the post is not found, 404.

type Call = { client: 'session' | 'admin'; table: string; ops: Array<[string, unknown[]]> }
const calls: Call[] = []
const POST_ROW = { id: 'p1', business_id: 'b1', platform: 'facebook', caption: 'hi', hashtags: [], businesses: { user_id: 'u1', name: 'Sip' } }

function client(kind: 'session' | 'admin') {
  return {
    auth: { getUser: async () => ({ data: { user: kind === 'session' ? sessionUser : null } }) },
    from: (table: string) => {
      const c: Call = { client: kind, table, ops: [] }
      calls.push(c)
      const result = () => {
        // RLS: with no session, the session client sees nothing.
        const visible = kind === 'admin' || sessionUser !== null
        if (table === 'social_posts') return { data: visible ? POST_ROW : null, error: null }
        return { data: null, error: null } // no active connection
      }
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'in', 'update']) q[m] = (...a: unknown[]) => { c.ops.push([m, a]); return q }
      q.single = async () => { c.ops.push(['single', []]); return result() }
      q.maybeSingle = async () => { c.ops.push(['maybeSingle', []]); return result() }
      q.then = (res: (v: unknown) => void) => res({ data: [{ id: 'p1' }], error: null })
      return q
    },
  }
}
let sessionUser: { id: string } | null = null
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client('session') }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: client('admin') }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

async function publish(headers: Record<string, string>): Promise<Response> {
  const { POST } = await import('./route')
  const call = POST as unknown as (r: Request, c: unknown) => Promise<Response>
  return call(new Request('http://aria.test/api/social/posts/p1/publish', { method: 'POST', headers }),
    { params: Promise.resolve({ id: 'p1' }) })
}

beforeEach(() => { calls.length = 0; sessionUser = null; process.env.CRON_SECRET = 'test-cron-secret' })

describe('POST /api/social/posts/[id]/publish', () => {
  it('a session-less cron call finds the post through supabaseAdmin', async () => {
    const res = await publish({ authorization: 'Bearer test-cron-secret' })
    // Post found; this fixture has no active connection, so the route stops at 400.
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Facebook is not connected. Connect it under Social first, then pick a time.')
    // M180 — and the post says so itself, instead of being tried again every five minutes until it is too old.
    expect(calls.some(c => c.ops.some(([m, a]) => m === 'update' && (a[0] as { status?: string }).status === 'failed'))).toBe(true)
    const postRead = calls.find(c => c.table === 'social_posts')!
    expect(postRead.client).toBe('admin')
    expect(postRead.ops.map(o => o[0])).toContain('maybeSingle')
    expect(calls.find(c => c.table === 'social_connections')!.client).toBe('admin')
  })

  it('the cookie path still uses the session client and its ownership check', async () => {
    sessionUser = { id: 'u1' }
    const res = await publish({})
    expect(res.status).toBe(400)
    expect(calls.every(c => c.client === 'session')).toBe(true)
  })

  it('the cookie path without a session is 401', async () => {
    const res = await publish({})
    expect(res.status).toBe(401)
  })
})
