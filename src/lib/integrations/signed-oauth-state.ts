import { createHmac, randomBytes, timingSafeEqual } from 'crypto'

// FIX-AUTHZ-SWEEP-1 (20 Dec 2026) — stateless, signed OAuth `state` for the social-connect flows
// (Meta, Google Business, TikTok) whose callbacks used to receive the bare business_id as `state`.
// A bare id binds nothing: an attacker could finish an OAuth dance with THEIR OWN account and send
// a victim (signed in to Aria) the callback URL with state=<victim's business_id>; the victim's
// session passes the callback's ownership check and their business gets connected to the attacker's
// page/account (classic OAuth login-CSRF). This state carries business + initiating user + purpose +
// expiry under an HMAC, and verifyOAuthState() refuses it unless the CURRENT session is the user who
// started the flow.
//
// Why not issueOAuthState()/redeemOAuthState() (src/lib/integrations/oauth-state.ts, the canonical
// one for Xero/Slack): it persists a 'pending' row in pos_oauth_integrations, and that table is
// listed raw by /api/pos/suppliers/integrations and /api/pos/integrations — a social connect would
// leave a stray pending "integration" on those screens. Social connections live in
// social_connections, not pos_oauth_integrations. Logged in docs/aria/RUN-FIX-AUTHZ-SWEEP-1.md.
//
// Fails CLOSED: with no secret configured, sign throws and verify returns null.

const TTL_MS = 15 * 60 * 1000

function secret(): string | null {
  return process.env.OAUTH_STATE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || null
}

function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function b64urlDecode(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
}
function sign(payload: string, key: string): string {
  return b64url(createHmac('sha256', key).update('oauth-state.v1.' + payload).digest())
}

interface StatePayload { b: string; u: string; p: string; e: number; n: string }

/** Mint a state value binding (businessId, userId, purpose) for TTL_MS. */
export function signOAuthState(businessId: string, userId: string, purpose: string, now: number = Date.now()): string {
  const key = secret()
  if (!key) throw new Error('OAuth state secret not configured')
  const body: StatePayload = { b: businessId, u: userId, p: purpose, e: now + TTL_MS, n: b64url(randomBytes(9)) }
  const payload = b64url(Buffer.from(JSON.stringify(body)))
  return payload + '.' + sign(payload, key)
}

/**
 * Returns the business_id the state was minted for, or null if the state is missing, malformed,
 * tampered with, expired, minted for another purpose, or minted for a different user than the one
 * now signed in. Callers still run their own ownership check on the returned id.
 */
export function verifyOAuthState(
  state: string | null | undefined,
  purpose: string,
  userId: string | null | undefined,
  now: number = Date.now(),
): string | null {
  const key = secret()
  if (!key || !state || !userId) return null
  const dot = state.indexOf('.')
  if (dot <= 0 || dot !== state.lastIndexOf('.')) return null
  const payload = state.slice(0, dot)
  const got = Buffer.from(state.slice(dot + 1))
  const want = Buffer.from(sign(payload, key))
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  let body: StatePayload
  try { body = JSON.parse(b64urlDecode(payload).toString('utf8')) as StatePayload } catch { return null }
  if (!body || typeof body.b !== 'string' || typeof body.u !== 'string') return null
  if (body.p !== purpose || body.u !== userId) return null
  if (typeof body.e !== 'number' || body.e < now) return null
  return body.b
}
