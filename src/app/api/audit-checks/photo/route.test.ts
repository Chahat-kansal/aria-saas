import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-SAFETY-1 PHASE 8 — an audit's photos belong to the business that owns the audit.

const MY_BIZ = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const MY_AUDIT = '11111111-1111-4111-8111-111111111111'
const OTHER_AUDIT = '22222222-2222-4222-8222-222222222222' // belongs to another business

const audits: Record<string, string> = { [MY_AUDIT]: MY_BIZ, [OTHER_AUDIT]: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }
const calls = { uploads: 0, inserts: 0, photoReads: 0 }

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) } }),
}))
vi.mock('@/lib/community/resolveOwnerBusinessId', () => ({ resolveOwnerBusinessId: async () => MY_BIZ }))
vi.mock('@vercel/blob', () => ({ put: async () => { calls.uploads++; return { url: 'https://blob.example/x.jpg' } } }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (t: string) => {
      const f: Record<string, string> = {}
      const q: Record<string, unknown> = {}
      q.select = () => q
      q.limit = () => q
      q.eq = (c: string, v: string) => { f[c] = v; return q }
      q.maybeSingle = async () => ({ data: t === 'pos_shift_audits' && audits[f.id] === f.business_id ? { id: f.id } : null, error: null })
      q.insert = (row: { audit_id: string }) => { calls.inserts++; return { select: () => ({ single: async () => ({ data: { id: 'ph-1', ...row }, error: null }) }) } }
      q.then = (res: (v: unknown) => unknown) => { calls.photoReads++; return Promise.resolve({ data: [{ id: 'ph-1', photo_url: 'u' }], error: null }).then(res) }
      return q
    },
  },
}))

beforeEach(() => { calls.uploads = 0; calls.inserts = 0; calls.photoReads = 0; process.env.BLOB_READ_WRITE_TOKEN = 'test-token' })

function post(auditId: string) {
  const form = new FormData()
  form.append('audit_id', auditId)
  form.append('item_id', '33333333-3333-4333-8333-333333333333')
  form.append('photo', new File([new Uint8Array([1, 2, 3])], 'p.jpg', { type: 'image/jpeg' }))
  return new Request('http://x/api/audit-checks/photo', { method: 'POST', body: form })
}
const get = (auditId: string) => new Request('http://x/api/audit-checks/photo?audit_id=' + auditId)

describe('/api/audit-checks/photo — the audit must be the caller\'s', () => {
  it("POST to another business's audit_id → 404, and nothing is uploaded or written", async () => {
    const { POST } = await import('./route')
    const res = await POST(post(OTHER_AUDIT), undefined as never)
    expect(res.status).toBe(404)
    expect(calls.uploads).toBe(0)
    expect(calls.inserts).toBe(0)
  })
  it("GET another business's audit_id → 404, photos never read", async () => {
    const { GET } = await import('./route')
    const res = await GET(get(OTHER_AUDIT), undefined as never)
    expect(res.status).toBe(404)
    expect(calls.photoReads).toBe(0)
  })
  it('a non-uuid audit_id (the page currently sends "pending") → 404 before any upload', async () => {
    const { POST } = await import('./route')
    expect((await POST(post('pending'), undefined as never)).status).toBe(404)
    expect(calls.uploads).toBe(0)
  })
  it('own audit: POST uploads and records; GET lists', async () => {
    const { POST, GET } = await import('./route')
    const res = await POST(post(MY_AUDIT), undefined as never)
    expect(res.status).toBe(200)
    expect(calls.uploads).toBe(1)
    expect(calls.inserts).toBe(1)
    const g = await GET(get(MY_AUDIT), undefined as never)
    expect(g.status).toBe(200)
    expect((await g.json()).photos).toHaveLength(1)
  })
})
