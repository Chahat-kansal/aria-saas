// AUTH-HARDEN-1 P1 — behavioural test of the MFA gate in the real middleware function. Supabase is
// mocked at the @supabase/ssr boundary; everything else is the shipped middleware code.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const state: {
  user: { id: string; factors?: Array<{ status: string }> } | null
  token: string
} = { user: null, token: '' }

vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: state.user }, error: null }),
      getSession: async () => ({ data: { session: state.token ? { access_token: state.token } : null }, error: null }),
    },
    from: () => {
      const q: Record<string, unknown> = {}
      for (const k of ['select', 'eq', 'limit', 'order']) q[k] = () => q
      q.maybeSingle = async () => ({ data: null, error: null })
      return q
    },
  }),
}))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: async () => ({ success: true, reset: 0 }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))

import { middleware } from './middleware'

function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${b64({ alg: 'HS256' })}.${b64(payload)}.sig`
}
const req = (path: string) => new NextRequest(new URL(path, 'https://ariaos.site'))
const loc = (res: Response) => res.headers.get('location')

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
  state.user = null
  state.token = ''
})

describe('middleware MFA gate', () => {
  it('owner WITHOUT MFA reaches the dashboard exactly as before', async () => {
    state.user = { id: 'u1', factors: [] }
    state.token = jwt({ aal: 'aal1', amr: [{ method: 'password', timestamp: 1 }] })
    const res = await middleware(req('/dashboard'))
    expect(loc(res)).toBeNull()
  })

  it('owner WITH a verified authenticator but a password-only session → /login/mfa', async () => {
    state.user = { id: 'u1', factors: [{ status: 'verified' }] }
    state.token = jwt({ aal: 'aal1', amr: [{ method: 'password', timestamp: 1 }] })
    const res = await middleware(req('/dashboard/pos'))
    const to = new URL(loc(res) ?? '', 'https://ariaos.site')
    expect(to.pathname).toBe('/login/mfa')
    expect(to.searchParams.get('redirectTo')).toBe('/dashboard/pos')
  })

  it('aal2 session goes through', async () => {
    state.user = { id: 'u1', factors: [{ status: 'verified' }] }
    state.token = jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: 2 }, { method: 'password', timestamp: 1 }] })
    expect(loc(await middleware(req('/dashboard')))).toBeNull()
  })

  it('unverified (abandoned) enrolment never gates', async () => {
    state.user = { id: 'u1', factors: [{ status: 'unverified' }] }
    state.token = jwt({ aal: 'aal1', amr: [] })
    expect(loc(await middleware(req('/dashboard')))).toBeNull()
  })

  it('also gates the owner phone app and /profile, and /admin', async () => {
    state.user = { id: 'u1', factors: [{ status: 'verified' }] }
    state.token = jwt({ aal: 'aal1', amr: [{ method: 'password', timestamp: 1 }] })
    for (const p of ['/owner/sip-ff5055', '/profile', '/admin']) {
      expect(new URL(loc(await middleware(req(p))) ?? 'https://x/none').pathname).toBe('/login/mfa')
    }
  })

  it('owner app with no session is untouched (no new login redirect)', async () => {
    expect(loc(await middleware(req('/owner/sip-ff5055')))).toBeNull()
  })
})
