import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { signOAuthState } from '@/lib/integrations/signed-oauth-state'

// FIX-AUTHZ-SWEEP-1 P6 — five OAuth callbacks took `state` as a bare business_id. Each must now
// refuse (a) a bare business_id and (b) a validly signed state minted for ANOTHER user, before the
// authorisation code is exchanged (no fetch), and accept a state minted for the signed-in user.
//
// MUTATION CHECK: restore any callback's old `state`-as-business_id lookup → its "bare id" case goes
// red (the owner check passes for the victim's own business and the code is exchanged).

const OWN = '11111111-1111-4111-8111-111111111111'
const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ error: 'stop_here' }), { status: 400 }))

process.env.ARIA_MASTER_ENCRYPTION_KEY = 'ab'.repeat(32) // M80 — a new sign-in is refused when there is no key to lock it with
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'victim' } }, error: null }) },
    from: () => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      const done = async () => ({ data: f.id === OWN && f.user_id === 'victim' ? { id: OWN, name: 'Mine' } : null, error: null })
      Object.assign(q, {
        select: () => q, limit: () => q, upsert: async () => ({ error: null }),
        eq: (k: string, v: unknown) => { f[k] = v; return q },
        maybeSingle: done, single: done,
      })
      return q
    },
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/encryption', () => ({ encryptFieldSafe: (v: string) => v }))

let savedSecret: string | undefined
let savedApp: string | undefined
beforeEach(() => {
  savedSecret = process.env.OAUTH_STATE_SECRET
  savedApp = process.env.NEXT_PUBLIC_APP_URL
  process.env.OAUTH_STATE_SECRET = 'unit-test-secret'
  process.env.NEXT_PUBLIC_APP_URL = 'https://app.test'
  fetchSpy.mockClear()
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => {
  vi.unstubAllGlobals()
  if (savedSecret === undefined) delete process.env.OAUTH_STATE_SECRET; else process.env.OAUTH_STATE_SECRET = savedSecret
  if (savedApp === undefined) delete process.env.NEXT_PUBLIC_APP_URL; else process.env.NEXT_PUBLIC_APP_URL = savedApp
})

const CALLBACKS: Array<[string, string, () => Promise<{ GET: unknown }>]> = [
  ['integrations/facebook/callback', 'meta', () => import('./integrations/facebook/callback/route')],
  ['integrations/instagram/callback', 'meta', () => import('./integrations/instagram/callback/route')],
  ['integrations/google/callback', 'google_business', () => import('./integrations/google/callback/route')],
  ['social/google/callback', 'social_google', () => import('./social/google/callback/route')],
  ['social/callback/tiktok', 'social_tiktok', () => import('./social/callback/tiktok/route')],
]

async function hit(load: () => Promise<{ GET: unknown }>, state: string) {
  const { GET } = await load()
  const res = await (GET as (r: Request) => Promise<Response>)(new Request(`http://t/cb?code=abc&state=${encodeURIComponent(state)}`))
  return { status: res.status, location: res.headers.get('location') ?? '' }
}

describe('OAuth callbacks bind state to the initiating user', () => {
  for (const [name, purpose, load] of CALLBACKS) {
    it(`${name}: bare business_id state → refused before code exchange`, async () => {
      const r = await hit(load, OWN)
      expect(r.location).toContain('invalid_state')
      expect(fetchSpy).not.toHaveBeenCalled()
    })
    it(`${name}: state signed for another user → refused before code exchange`, async () => {
      const r = await hit(load, signOAuthState(OWN, 'attacker', purpose))
      expect(r.location).toContain('invalid_state')
      expect(fetchSpy).not.toHaveBeenCalled()
    })
    it(`${name}: state signed for the signed-in owner → proceeds to code exchange`, async () => {
      const r = await hit(load, signOAuthState(OWN, 'victim', purpose))
      expect(r.location).not.toContain('invalid_state')
      expect(fetchSpy).toHaveBeenCalled()
    })
  }
})

// The initiating side: each connect route must only mint state for a business the caller owns,
// and the state it sends must verify for that caller (and never be the bare business_id).
describe('OAuth connect routes mint a signed state for an owned business only', () => {
  const FOREIGN = '22222222-2222-4222-8222-222222222222'
  const env: Record<string, string | undefined> = {}
  const KEYS = ['GOOGLE_CLIENT_ID', 'GOOGLE_BUSINESS_CLIENT_ID', 'TIKTOK_CLIENT_KEY', 'META_FBLB_CONFIG_ID', 'META_APP_ID', 'FACEBOOK_REDIRECT_URI']
  beforeEach(() => { for (const k of KEYS) { env[k] = process.env[k]; process.env[k] = 'x-' + k } })
  afterEach(() => { for (const k of KEYS) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k] } })

  const CONNECTS: Array<[string, string, (bid: string) => Promise<Response>]> = [
    ['social/google/connect', 'social_google', async (bid) => {
      const { GET } = await import('./social/google/connect/route')
      return (GET as (r: Request) => Promise<Response>)(new Request(`http://t/x?business_id=${bid}`))
    }],
    ['social/connect/tiktok', 'social_tiktok', async (bid) => {
      const { GET } = await import('./social/connect/tiktok/route')
      const { NextRequest } = await import('next/server')
      return (GET as unknown as (r: Request) => Promise<Response>)(new NextRequest(`http://t/x?business_id=${bid}`))
    }],
    ['integrations/connect/facebook', 'meta', async (bid) => {
      const { GET } = await import('./integrations/connect/[platform]/route')
      return (GET as (r: Request, c: unknown) => Promise<Response>)(new Request(`http://t/x?business_id=${bid}`), { params: Promise.resolve({ platform: 'facebook' }) })
    }],
    ['integrations/connect/google_business', 'google_business', async (bid) => {
      const { GET } = await import('./integrations/connect/[platform]/route')
      return (GET as (r: Request, c: unknown) => Promise<Response>)(new Request(`http://t/x?business_id=${bid}`), { params: Promise.resolve({ platform: 'google_business' }) })
    }],
  ]
  for (const [name, purpose, call] of CONNECTS) {
    it(`${name}: foreign business → refused, no OAuth redirect`, async () => {
      const res = await call(FOREIGN)
      expect([403, 404]).toContain(res.status)
    })
    it(`${name}: own business → state verifies for this user only`, async () => {
      const { verifyOAuthState } = await import('@/lib/integrations/signed-oauth-state')
      const res = await call(OWN)
      const state = new URL(res.headers.get('location') ?? 'http://none').searchParams.get('state')
      expect(state).not.toBe(OWN)
      expect(verifyOAuthState(state, purpose, 'victim')).toBe(OWN)
      expect(verifyOAuthState(state, purpose, 'attacker')).toBeNull()
    })
  }
})
