import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 — visa_clients has NO business_id column; the live schema has agent_id and
// deleted_at. export-data read it, and delete-all-data soft-deleted it, `.eq('business_id', ...)`,
// which never matched a client. Both now scope visa_clients to agent_id = user.id, as generate-doc,
// chat and monitor do. delete-all-data still does the same soft delete; only the filter column changed.
//
// Follow-up: visa_applications and visa_documents have no business_id either (live-checked) and
// are scoped the same way.
//
// MUTATION CHECK: put `.eq('business_id', businessId)` back on any of the three tables' queries in
// either route and that route's test goes red.

const calls: Array<{ table: string; ops: Array<[string, unknown[]]> }> = []
function q(table: string) {
  const c = { table, ops: [] as Array<[string, unknown[]]> }
  calls.push(c)
  const res = () => {
    if (table === 'businesses') return { data: { id: 'b1', name: 'Sip' }, error: null }
    return { data: [], error: null }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: unknown) => unknown) => Promise.resolve(res()).then(a)
      return (...args: unknown[]) => {
        c.ops.push([String(k), args])
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(res())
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
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => fakeClient }))
vi.mock('@/lib/audit', () => ({ logAuditEvent: vi.fn(async () => undefined) }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

const clientsCall = (t = 'visa_clients') => calls.find(c => c.table === t)!
const VISA_TABLES = ['visa_clients', 'visa_applications', 'visa_documents']
const eqs = (c: { ops: Array<[string, unknown[]]> }) => c.ops.filter(o => o[0] === 'eq').map(o => o[1])

beforeEach(() => { calls.length = 0 })

describe('visa_clients is scoped by agent_id', () => {
  it('export-data reads the caller\'s own, non-deleted clients', async () => {
    const { POST } = await import('./export-data/route')
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(
      new Request('http://aria.test/api/visa/export-data?business_id=b1', { method: 'POST' }))
    expect(res.status).toBe(200)
    for (const t of VISA_TABLES) {
      const c = clientsCall(t)
      expect(eqs(c), t).toEqual([['agent_id', 'u1']])
      expect(c.ops.find(o => o[0] === 'is')?.[1], t).toEqual(['deleted_at', null])
    }
  })

  it('delete-all-data soft-deletes the caller\'s own clients (same update, only the filter changed)', async () => {
    const { DELETE } = await import('./delete-all-data/route')
    const res = await (DELETE as unknown as (r: Request) => Promise<Response>)(
      new Request('http://aria.test/api/visa/delete-all-data?business_id=b1', {
        method: 'DELETE', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirm: 'DELETE ALL VISA DATA' }),
      }))
    expect(res.status).toBe(200)
    for (const t of VISA_TABLES) {
      const c = clientsCall(t)
      const upd = c.ops.find(o => o[0] === 'update')![1][0] as Record<string, unknown>
      expect(Object.keys(upd).sort(), t).toEqual(['deleted_at', 'deletion_scheduled_at'])
      expect(c.ops.some(o => o[0] === 'delete'), t).toBe(false)
      expect(eqs(c), t).toEqual([['agent_id', 'u1']])
      expect(c.ops.find(o => o[0] === 'is')?.[1], t).toEqual(['deleted_at', null])
    }
  })
})
