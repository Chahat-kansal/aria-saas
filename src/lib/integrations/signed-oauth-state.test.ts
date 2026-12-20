import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { signOAuthState, verifyOAuthState } from './signed-oauth-state'

// FIX-AUTHZ-SWEEP-1 — the signed state must bind business + initiating user + purpose + expiry.
// MUTATION CHECK: drop the `body.u !== userId` comparison → "another user" goes red; drop the
// timingSafeEqual/signature comparison → "tampered" goes red; drop `body.e < now` → "expired" red.

const B = '11111111-1111-4111-8111-111111111111'
const OTHER_B = '22222222-2222-4222-8222-222222222222'
let saved: { s?: string; k?: string }

beforeEach(() => {
  saved = { s: process.env.OAUTH_STATE_SECRET, k: process.env.SUPABASE_SERVICE_ROLE_KEY }
  process.env.OAUTH_STATE_SECRET = 'unit-test-secret'
})
afterEach(() => {
  if (saved.s === undefined) delete process.env.OAUTH_STATE_SECRET; else process.env.OAUTH_STATE_SECRET = saved.s
  if (saved.k === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = saved.k
})

describe('signed OAuth state', () => {
  it('round-trips for the same user and purpose', () => {
    expect(verifyOAuthState(signOAuthState(B, 'u1', 'meta'), 'meta', 'u1')).toBe(B)
  })
  it('is refused for another user (the OAuth-CSRF case)', () => {
    expect(verifyOAuthState(signOAuthState(B, 'attacker', 'meta'), 'meta', 'victim')).toBeNull()
  })
  it('is refused for another purpose', () => {
    expect(verifyOAuthState(signOAuthState(B, 'u1', 'meta'), 'google_business', 'u1')).toBeNull()
  })
  it('a bare business_id is refused', () => {
    expect(verifyOAuthState(B, 'meta', 'u1')).toBeNull()
  })
  it('a tampered payload is refused', () => {
    const s = signOAuthState(B, 'u1', 'meta')
    const [, sig] = s.split('.')
    const forged = Buffer.from(JSON.stringify({ b: OTHER_B, u: 'u1', p: 'meta', e: Date.now() + 60_000, n: 'x' }))
      .toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    expect(verifyOAuthState(forged + '.' + sig, 'meta', 'u1')).toBeNull()
  })
  it('expires', () => {
    const t0 = Date.now()
    const s = signOAuthState(B, 'u1', 'meta', t0)
    expect(verifyOAuthState(s, 'meta', 'u1', t0 + 14 * 60_000)).toBe(B)
    expect(verifyOAuthState(s, 'meta', 'u1', t0 + 16 * 60_000)).toBeNull()
  })
  it('a state signed under another secret is refused', () => {
    const s = signOAuthState(B, 'u1', 'meta')
    process.env.OAUTH_STATE_SECRET = 'rotated'
    expect(verifyOAuthState(s, 'meta', 'u1')).toBeNull()
  })
  it('fails closed with no secret', () => {
    delete process.env.OAUTH_STATE_SECRET
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
    expect(() => signOAuthState(B, 'u1', 'meta')).toThrow()
    expect(verifyOAuthState('a.b', 'meta', 'u1')).toBeNull()
  })
  it('no signed-in user → refused', () => {
    expect(verifyOAuthState(signOAuthState(B, 'u1', 'meta'), 'meta', null)).toBeNull()
  })
})
