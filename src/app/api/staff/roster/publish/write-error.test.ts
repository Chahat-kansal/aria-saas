import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-4 C1 — a roster whose pos_rosters write failed must not be texted/emailed to staff,
// and the route must answer 500 instead of ok:true.
// MUTATION CHECK: drop the `if (writeErr) return ... 500` line in route.ts and the first test goes red.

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

const sms = vi.fn(async () => ({ ok: true }))
// Who may pass the owner gate is tested in lib/staff/team3-lock.test.ts; here the signed-in user is the owner.
vi.mock('@/lib/staff/team-actor', async orig => (await import('@/lib/staff/test-owner')).ownerGates(orig))
const sync = vi.fn(async (_bid: string) => ({}))
vi.mock('@/lib/staff/notices-store', () => ({ syncNotices: (bid: string) => sync(bid) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: (...a: unknown[]) => sms(...(a as [])) }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

const fetchSpy = vi.fn(async () => new Response('{}', { status: 200 }))
const shift = { staff_member_id: 's1', start_time: '2026-12-21T09:00:00', end_time: '2026-12-21T17:00:00' }
const post = async () => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://aria.test/api/staff/roster/publish', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ week_start: '2026-12-21', shifts: [shift] }),
  }))
}
const staffRow = { id: 's1', first_name: 'Sam', mobile: '+61400000000', work_email: 'sam@aria.test' }
beforeEach(() => {
  calls.length = 0; sms.mockClear(); sync.mockClear(); fetchSpy.mockClear()
  vi.stubGlobal('fetch', fetchSpy)
  process.env.RESEND_API_KEY = 'test'
})

describe('POST /api/staff/roster/publish', () => {
  it('a failed roster insert answers 500 and messages nobody', async () => {
    resolve = (t, ops) => {
      if (t === 'pos_rosters' && writeOp(ops)) return { data: null, error: { message: 'boom' } }
      if (t === 'staff_members') return { data: [staffRow], error: null }
      return { data: null, error: null }
    }
    const res = await post()
    expect(res.status).toBe(500)
    expect(sms).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('a failed existing-roster read answers 500 and messages nobody', async () => {
    resolve = (t, ops) => {
      if (t === 'pos_rosters' && !writeOp(ops)) return { data: null, error: { message: 'read failed' } }
      if (t === 'staff_members') return { data: [staffRow], error: null }
      return { data: null, error: null }
    }
    const res = await post()
    expect(res.status).toBe(500)
    expect(sms).not.toHaveBeenCalled()
    expect(calls.some((c) => c.table === 'pos_rosters' && c.ops.includes('insert'))).toBe(false)
  })
  it('a saved roster is sent', async () => {
    resolve = (t) => (t === 'staff_members' ? { data: [staffRow], error: null } : { data: null, error: null })
    const res = await post()
    expect(res.status).toBe(200)
    expect(sms).toHaveBeenCalledTimes(1)
    expect((await res.json()).notified).toBe(1)
  })

  // LIVE-REPAIR-4 follow-up — a failed staff read sends nothing; notified counts only successful sends.
  // MUTATION CHECK: drop `if (staffErr) return` → first test red; restore the unconditional notified++ → second red.
  it('a failed staff read answers 500 and messages nobody', async () => {
    resolve = (t) => (t === 'staff_members' ? { data: null, error: { message: 'read failed' } } : { data: null, error: null })
    const res = await post()
    expect(res.status).toBe(500)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('notified counts only staff whose send reported success', async () => {
    resolve = (t) => (t === 'staff_members' ? { data: [staffRow], error: null } : { data: null, error: null })
    sms.mockResolvedValueOnce({ ok: false })
    fetchSpy.mockResolvedValueOnce(new Response('{}', { status: 500 }))
    const res = await post()
    expect(res.status).toBe(200)
    expect((await res.json()).notified).toBe(0)
  })
  it('an SMS-only staff member who received it counts as notified', async () => {
    resolve = (t) => (t === 'staff_members' ? { data: [{ id: 's1', first_name: 'Sam', mobile: '+61400000000' }], error: null } : { data: null, error: null })
    const res = await post()
    expect((await res.json()).notified).toBe(1)
  })
  // TEAM-3 — the in-app notice goes out with the publish, not within 15 minutes.
  it('sends the in-app notice once, for this business, after the roster is saved', async () => {
    resolve = (t) => (t === 'staff_members' ? { data: [staffRow], error: null } : { data: null, error: null })
    let savedFirst = false
    sync.mockImplementationOnce(async () => { savedFirst = calls.some(c => c.table === 'pos_rosters' && !!writeOp(c.ops)); return {} })
    expect((await post()).status).toBe(200)
    expect(sync.mock.calls).toEqual([['b1']])
    expect(savedFirst).toBe(true)
  })
  it('sends no notice for a roster that was not saved', async () => {
    resolve = (t, ops) => (t === 'pos_rosters' && writeOp(ops) ? { data: null, error: { message: 'boom' } } : { data: null, error: null })
    expect((await post()).status).toBe(500)
    expect(sync).not.toHaveBeenCalled()
  })
  it('a notice that fails does not undo or hide the publish', async () => {
    resolve = (t) => (t === 'staff_members' ? { data: [staffRow], error: null } : { data: null, error: null })
    sync.mockRejectedValueOnce(new Error('push is down'))
    const res = await post()
    expect(res.status).toBe(200)
    expect((await res.json()).notified).toBe(1)
  })
})
