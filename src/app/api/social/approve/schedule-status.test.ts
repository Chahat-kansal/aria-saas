import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 D5 — founder decision: approved + due = post, one publisher (cron/publish-scheduled,
// status='scheduled' AND approval_status='approved'). Approving a post that has a time must make it
// 'scheduled'; without a time it stays 'approved'.
//
// MUTATION CHECK: delete `if (effectiveScheduledFor) updates.status = 'scheduled';` → tests 1 and 2 red.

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
  auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'admin@aria.test' } }, error: null }) },
}
const writeOp = (ops: string[]) => ops.find((o) => ['update', 'delete', 'insert', 'upsert'].includes(o))
const rows: Record<string, unknown>[] = []
const origFrom = fakeClient.from
fakeClient.from = (t: string) => {
  const b = origFrom(t)
  return new Proxy(b, { get(target, k) {
    if (k === 'update') return (r: Record<string, unknown>) => { rows.push(r); return target.update(r) }
    return target[k as keyof typeof target]
  } })
}
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

let existing: string | null = null, connected = true
beforeEach(() => {
  rows.length = 0; calls.length = 0; existing = null; connected = true
  resolve = (t, ops) => t === 'social_connections' ? { data: connected ? [{ platform: 'facebook', is_active: true, platform_page_id: 'pg' }] : [], error: null } : t === 'businesses' ? { data: { id: 'b1' }, error: null }
    : writeOp(ops) ? { data: { id: 'p1' }, error: null }
    : { data: { scheduled_for: existing, platform: 'facebook' }, error: null }
})
async function approve(body: Record<string, unknown>) {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/social/approve', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ post_id: 'p1', business_id: 'b1', ...body }),
  }))
}

describe('POST /api/social/approve — lifecycle', () => {
  it('a time in the request → status scheduled', async () => {
    const res = await approve({ scheduled_for: '2026-12-20T08:00:00Z' })
    expect(res.status).toBe(200)
    expect(rows[0]).toMatchObject({ status: 'scheduled', approval_status: 'approved', scheduled_for: '2026-12-20T08:00:00Z' })
  })
  it('a time already on the row (growth post / suggestion) → status scheduled', async () => {
    existing = '2026-12-20T08:00:00Z'
    await approve({})
    expect(rows[0]).toMatchObject({ status: 'scheduled', approval_status: 'approved' })
  })
  it('M180 — the platform is not connected → says so, and the post is not touched', async () => {
    connected = false; existing = '2026-12-20T08:00:00Z'
    const res = await approve({})
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('Facebook is not connected. Connect it under Social first, then pick a time.')
    expect(rows).toEqual([])
  })
  it('no time anywhere → stays approved', async () => {
    await approve({})
    expect(rows[0]).toMatchObject({ status: 'approved', approval_status: 'approved' })
  })
})
