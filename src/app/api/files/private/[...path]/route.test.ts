import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-SAFETY-1 PHASE 3 — the owner-checked door to private files.

const BIZ = 'ff5055a0-c351-4ada-817a-1804961035f3'
const OTHER_BIZ = '99999999-8888-4777-8666-555555555555'
const USER = '11111111-2222-4333-8444-555555555555'

const auth: { user: { id: string } | null; owned: string[] } = { user: { id: USER }, owned: [BIZ] }

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: auth.user } }) },
    from: () => {
      const f: Record<string, string> = {}
      const q: Record<string, unknown> = {}
      q.select = () => q
      q.eq = (col: string, v: string) => { f[col] = v; return q }
      q.limit = () => q
      q.maybeSingle = async () => ({ data: f.user_id === auth.user?.id && auth.owned.includes(f.id) ? { id: f.id } : null, error: null })
      return q
    },
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { storage: { from: () => ({ createSignedUrl: async (p: string, ttl: number) => ({ data: { signedUrl: `https://storage.example/${p}?ttl=${ttl}` }, error: null }) }) } },
}))

async function open(segments: string[]) {
  const { GET } = await import('./route')
  return GET(new Request('http://x/api/files/private/' + segments.join('/')), { params: { path: segments } })
}

beforeEach(() => { auth.user = { id: USER }; auth.owned = [BIZ] })

describe('GET /api/files/private/[...path]', () => {
  it('the owner of the business gets a 60-second signed redirect, never cached', async () => {
    const res = await open(['compliance', 'b', BIZ, 'licence.pdf'])
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`https://storage.example/compliance/b/${BIZ}/licence.pdf?ttl=60`)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })
  it("another business's file is 404 (not 403 — no probing)", async () => {
    expect((await open(['compliance', 'b', OTHER_BIZ, 'licence.pdf'])).status).toBe(404)
  })
  it('a user-scoped file opens only for that user', async () => {
    expect((await open(['visa-docs', 'u', USER, 'passport.pdf'])).status).toBe(302)
    expect((await open(['visa-docs', 'u', OTHER_BIZ, 'passport.pdf'])).status).toBe(404)
  })
  it('signed-out is 401; a malformed path is 404', async () => {
    auth.user = null
    expect((await open(['compliance', 'b', BIZ, 'licence.pdf'])).status).toBe(401)
    auth.user = { id: USER }
    expect((await open(['compliance', 'b', BIZ, '..'])).status).toBe(404)
  })
})
