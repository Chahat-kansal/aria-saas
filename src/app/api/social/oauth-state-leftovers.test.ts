import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { signOAuthState, verifyOAuthState } from '@/lib/integrations/signed-oauth-state'

// FIX-SECURITY-LEFTOVERS-1 item 1 — social/callback/facebook and social/callback/google resolved the
// business from the session and treated `state` as a return path (facebook) or ignored it (google).
// Same OAuth-CSRF class FIX-AUTHZ-SWEEP-1 P6 closed elsewhere: a signed-in victim sent a crafted
// callback URL got the ATTACKER's account attached to their business. Each callback must now refuse,
// BEFORE the authorisation code is exchanged (no fetch): no state, the old plain return-path state,
// a bare business_id, a state signed for another user, and a state signed for another flow.
//
// MUTATION CHECK: restore either callback's old session-only business lookup → its "no state" /
// "return-path state" / "other user" cases go red (the code is exchanged).

const OWN = '11111111-1111-4111-8111-111111111111'
const FOREIGN = '22222222-2222-4222-8222-222222222222'
const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ error: 'stop_here' }), { status: 400 }))
let sessionUser: { id: string } | null = { id: 'victim' }

process.env.ARIA_MASTER_ENCRYPTION_KEY = 'ab'.repeat(32) // M80 — a new sign-in is refused when there is no key to lock it with
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: sessionUser }, error: null }) },
    from: () => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      // victim owns exactly OWN. A lookup by user only (no id filter) resolves to OWN.
      const done = async () => ({
        data: f.user_id === 'victim' && (f.id === undefined || f.id === OWN) ? { id: OWN } : null,
        error: null,
      })
      Object.assign(q, {
        select: () => q, limit: () => q, order: () => q, upsert: async () => ({ error: null }),
        eq: (k: string, v: unknown) => { f[k] = v; return q },
        maybeSingle: done, single: done,
      })
      return q
    },
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))

const ENV = ['OAUTH_STATE_SECRET', 'NEXT_PUBLIC_APP_URL', 'FACEBOOK_APP_ID', 'GOOGLE_BUSINESS_CLIENT_ID']
const saved: Record<string, string | undefined> = {}
beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k]
  process.env.OAUTH_STATE_SECRET = 'unit-test-secret'
  process.env.NEXT_PUBLIC_APP_URL = 'https://app.test'
  process.env.FACEBOOK_APP_ID = 'fb-app'
  process.env.GOOGLE_BUSINESS_CLIENT_ID = 'g-client'
  sessionUser = { id: 'victim' }
  fetchSpy.mockClear()
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => {
  vi.unstubAllGlobals()
  for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
})

type Load = () => Promise<{ GET: unknown }>
const CALLBACKS: Array<[string, string, Load]> = [
  ['social/callback/facebook', 'social_facebook:dashboard', () => import('./callback/facebook/route')],
  ['social/callback/google', 'social_callback_google', () => import('./callback/google/route')],
]

async function hit(load: Load, state: string | null) {
  const { GET } = await load()
  const qs = state === null ? 'code=abc' : `code=abc&state=${encodeURIComponent(state)}`
  const res = await (GET as (r: Request) => Promise<Response>)(new Request(`http://t/cb?${qs}`))
  return res.headers.get('location') ?? ''
}

describe('social callbacks bind state to the initiating user', () => {
  for (const [name, purpose, load] of CALLBACKS) {
    it(`${name}: no state → refused before code exchange`, async () => {
      expect(await hit(load, null)).toContain('invalid_state')
      expect(fetchSpy).not.toHaveBeenCalled()
    })
    it(`${name}: old plain return-path state → refused`, async () => {
      expect(await hit(load, 'dashboard')).toContain('invalid_state')
      expect(fetchSpy).not.toHaveBeenCalled()
    })
    it(`${name}: bare business_id state → refused`, async () => {
      expect(await hit(load, OWN)).toContain('invalid_state')
      expect(fetchSpy).not.toHaveBeenCalled()
    })
    it(`${name}: state signed for another user → refused`, async () => {
      expect(await hit(load, signOAuthState(OWN, 'attacker', purpose))).toContain('invalid_state')
      expect(fetchSpy).not.toHaveBeenCalled()
    })
    it(`${name}: state signed for another flow → refused`, async () => {
      expect(await hit(load, signOAuthState(OWN, 'victim', 'social_tiktok'))).toContain('invalid_state')
      expect(fetchSpy).not.toHaveBeenCalled()
    })
    it(`${name}: own-user state for a business they do not own → refused`, async () => {
      expect(await hit(load, signOAuthState(FOREIGN, 'victim', purpose))).toContain('no_business')
      expect(fetchSpy).not.toHaveBeenCalled()
    })
    it(`${name}: own-user state for their business → proceeds to code exchange`, async () => {
      expect(await hit(load, signOAuthState(OWN, 'victim', purpose))).not.toContain('invalid_state')
      expect(fetchSpy).toHaveBeenCalled()
    })
  }

  it('social/callback/facebook: the onboarding return path survives inside the signed state', async () => {
    // Stop after the code exchange with a thrown error; the error redirect must still not be invalid_state,
    // and a signed onboarding state must verify (return path preserved, not dropped).
    const loc = await hit(() => import('./callback/facebook/route'), signOAuthState(OWN, 'victim', 'social_facebook:onboarding'))
    expect(loc).not.toContain('invalid_state')
    expect(fetchSpy).toHaveBeenCalled()
  })
})

describe('social connect routes mint a signed, user-bound state', () => {
  async function connect(path: 'facebook' | 'google', qs = '') {
    const mod = path === 'facebook' ? await import('./connect/facebook/route') : await import('./connect/google/route')
    const res = await (mod.GET as (r: Request) => Promise<Response>)(new Request(`http://t/x${qs}`))
    return res.headers.get('location') ?? ''
  }

  it('facebook: signed-out → sent to login, no OAuth redirect', async () => {
    sessionUser = null
    expect(await connect('facebook')).toBe('https://app.test/login')
  })
  it('google: signed-out → sent to login, no OAuth redirect', async () => {
    sessionUser = null
    expect(await connect('google')).toBe('https://app.test/login')
  })
  it('facebook: state verifies for this user only, return path bound in', async () => {
    const state = new URL(await connect('facebook', '?return_to=onboarding')).searchParams.get('state')
    expect(state).not.toBe('onboarding')
    expect(verifyOAuthState(state, 'social_facebook:onboarding', 'victim')).toBe(OWN)
    expect(verifyOAuthState(state, 'social_facebook:onboarding', 'attacker')).toBeNull()
    expect(verifyOAuthState(state, 'social_facebook:dashboard', 'victim')).toBeNull()
  })
  it('facebook: default return path is dashboard', async () => {
    const state = new URL(await connect('facebook')).searchParams.get('state')
    expect(verifyOAuthState(state, 'social_facebook:dashboard', 'victim')).toBe(OWN)
  })
  it('google: state verifies for this user only', async () => {
    const state = new URL(await connect('google')).searchParams.get('state')
    expect(verifyOAuthState(state, 'social_callback_google', 'victim')).toBe(OWN)
    expect(verifyOAuthState(state, 'social_callback_google', 'attacker')).toBeNull()
  })
})
