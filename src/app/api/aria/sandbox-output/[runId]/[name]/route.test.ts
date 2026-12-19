import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// BRAIN-7 PHASE 3 — the owner-checked route. The business is resolved from the SESSION, never the
// request; disabled → 404; unauthenticated → 401; another business's run → 404.

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const RUN = '9b2f7c1e-0d6a-4f4e-9a51-2c3d4e5f6a7b'

const getUser = vi.fn()
const resolveBid = vi.fn()
const sign = vi.fn()

vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser } }) }))
vi.mock('@/lib/aria/deliverable-pdf', () => ({
  resolveDeliverableBusinessId: (...a: unknown[]) => resolveBid(...a),
  DELIVERABLE_PDF_BUCKET: 'reports', DELIVERABLE_PDF_SIGNED_TTL_SECONDS: 60,
}))
vi.mock('@/lib/sandbox/storage', async (orig) => {
  const real = await orig<typeof import('@/lib/sandbox/storage')>()
  return { ...real, signSandboxOutputUrl: (...a: unknown[]) => sign(...a) }
})

import { GET } from './route'

const OTHER = '11111111-2222-4333-8444-555555555555'
const call = (runId = RUN, name = 'page.pdf', url = 'http://x') => GET(new Request(url), { params: { runId, name } })

describe('GET /api/aria/sandbox-output/[runId]/[name]', () => {
  beforeEach(() => {
    process.env.ARIA_SANDBOX = '1'
    getUser.mockResolvedValue({ data: { user: { id: 'u1' } } })
    resolveBid.mockResolvedValue(BID)
    sign.mockResolvedValue('https://signed/url')
  })
  afterEach(() => { delete process.env.ARIA_SANDBOX; vi.clearAllMocks() })

  it('is inert (404) when ARIA_SANDBOX is off, without touching auth', async () => {
    delete process.env.ARIA_SANDBOX
    const r = await call()
    expect(r.status).toBe(404); expect(getUser).not.toHaveBeenCalled()
  })
  it('401 without a session', async () => {
    getUser.mockResolvedValue({ data: { user: null } })
    expect((await call()).status).toBe(401)
  })
  it('signs under the SESSION-resolved business and redirects, no-store', async () => {
    const r = await call()
    expect(r.status).toBe(302)
    expect(r.headers.get('location')).toBe('https://signed/url')
    expect(r.headers.get('cache-control')).toBe('private, no-store')
    expect(sign).toHaveBeenCalledWith(BID, RUN, 'page.pdf')
  })
  // Mutation M4 (read the business from the query string) first FAILED TO FAIL — no test sent one.
  it('ignores any business id the request carries', async () => {
    await call(RUN, 'page.pdf', `http://x/?bid=${OTHER}&business_id=${OTHER}&businessId=${OTHER}`)
    expect(sign).toHaveBeenCalledWith(BID, RUN, 'page.pdf')
  })
  it('another business’s run (no object under this prefix) → 404', async () => {
    sign.mockResolvedValue(null)
    expect((await call()).status).toBe(404)
  })
  it('bad ids / names → 404 without signing', async () => {
    for (const [r, n] of [['nope', 'a.pdf'], [RUN, '../a.pdf'], [RUN, 'a.sh']]) expect((await call(r, n)).status).toBe(404)
    expect(sign).not.toHaveBeenCalled()
  })
})
