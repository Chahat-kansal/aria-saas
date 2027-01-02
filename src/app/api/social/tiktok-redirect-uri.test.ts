import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { signOAuthState } from '@/lib/integrations/signed-oauth-state'
import { oauthRedirectUri } from '@/lib/integrations/oauth-redirect-uri'

// FIX-SECURITY-LEFTOVERS-1 item 2 — OAuth requires the redirect_uri at the authorize step and at the
// code exchange to be byte-identical. social/connect/tiktok used NEXT_PUBLIC_SITE_URL and
// social/callback/tiktok used NEXT_PUBLIC_APP_URL. This drives BOTH real routes under every env
// combination and asserts the two values are equal.
//
// MUTATION CHECK: put either route back on its own env var → the "both set, different" (and the
// "only one set") cases go red.

const OWN = '11111111-1111-4111-8111-111111111111'
const fetchSpy = vi.fn(async (_u: unknown, _i?: unknown) => new Response(JSON.stringify({ error: 'stop_here', error_description: 'stop' }), { status: 400 }))

process.env.ARIA_MASTER_ENCRYPTION_KEY = 'ab'.repeat(32) // M80 — a new sign-in is refused when there is no key to lock it with
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'victim' } }, error: null }) },
    from: () => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      const done = async () => ({ data: f.id === OWN && f.user_id === 'victim' ? { id: OWN } : null, error: null })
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

const KEYS = ['OAUTH_STATE_SECRET', 'NEXT_PUBLIC_APP_URL', 'NEXT_PUBLIC_SITE_URL', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET']
const saved: Record<string, string | undefined> = {}
beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k]
  process.env.OAUTH_STATE_SECRET = 'unit-test-secret'
  process.env.TIKTOK_CLIENT_KEY = 'tk'
  process.env.TIKTOK_CLIENT_SECRET = 'ts'
  delete process.env.NEXT_PUBLIC_APP_URL
  delete process.env.NEXT_PUBLIC_SITE_URL
  fetchSpy.mockClear()
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => {
  vi.unstubAllGlobals()
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
})

async function authorizeRedirectUri(): Promise<string | null> {
  const { GET } = await import('./connect/tiktok/route')
  const res = await GET(new NextRequest(`http://t/x?business_id=${OWN}`))
  return new URL(res.headers.get('location') ?? 'http://none').searchParams.get('redirect_uri')
}
async function exchangeRedirectUri(): Promise<string | null> {
  const { GET } = await import('./callback/tiktok/route')
  const state = signOAuthState(OWN, 'victim', 'social_tiktok')
  // With NEXT_PUBLIC_APP_URL unset the callback's OWN post-exchange redirect is relative and Next
  // throws "URL is malformed" — pre-existing, after the exchange, logged in the run log, not this
  // item. The exchange (what this asserts) has already happened by then.
  await (GET as (r: Request) => Promise<Response>)(new Request(`http://t/cb?code=abc&state=${encodeURIComponent(state)}`)).catch(() => null)
  const call = fetchSpy.mock.calls.find(c => String(c[0]).includes('/oauth/token'))
  if (!call) return null
  const body = (call[1] as RequestInit).body as URLSearchParams
  return body.get('redirect_uri')
}

const CASES: Array<[string, string | undefined, string | undefined, string]> = [
  ['both set, different', 'https://app.example', 'https://site.example', 'https://app.example/api/social/callback/tiktok'],
  ['only APP_URL', 'https://app.example', undefined, 'https://app.example/api/social/callback/tiktok'],
  ['only SITE_URL', undefined, 'https://site.example', 'https://site.example/api/social/callback/tiktok'],
  ['neither', undefined, undefined, 'https://www.ariaos.site/api/social/callback/tiktok'],
  ['trailing slash', 'https://app.example/', undefined, 'https://app.example/api/social/callback/tiktok'],
]

describe('TikTok authorize and exchange use one redirect_uri', () => {
  for (const [name, app, site, want] of CASES) {
    it(name, async () => {
      if (app !== undefined) process.env.NEXT_PUBLIC_APP_URL = app
      if (site !== undefined) process.env.NEXT_PUBLIC_SITE_URL = site
      const a = await authorizeRedirectUri()
      const b = await exchangeRedirectUri()
      expect(a).toBe(want)
      expect(b).toBe(want)
      expect(a).toBe(b)
    })
  }
  it('helper normalises a path without a leading slash', () => {
    expect(oauthRedirectUri('api/x', { NEXT_PUBLIC_APP_URL: 'https://a' })).toBe('https://a/api/x')
  })
})
