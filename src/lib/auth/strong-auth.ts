// AUTH-HARDEN-1 (19 Dec 2026) — the pure rules behind MFA, passkeys and step-up. No I/O here, so
// every rule below is unit-tested without a network or a database.
//
// FACTS THIS FILE RESTS ON — read live, not from memory (19 Dec 2026):
//   • Supabase MFA guide (supabase.com/docs/guides/auth/auth-mfa): the access token carries `aal`
//     ('aal1' | 'aal2') and `amr` — "an array of objects … ordered most recent method first", each
//     { method, timestamp } (unix seconds). TOTP shows as method "totp".
//   • auth-js 2.120.1 types (lib/types.d.ts AMRMethods) also list "mfa/totp" and "mfa/webauthn".
//   • Supabase Auth server source (github.com/supabase/auth, internal/models/factor.go): the
//     passkey sign-in AuthenticationMethod's String() is "passkey"; internal/api/
//     passkey_authentication.go issues the session with models.PasskeyLogin.
//   • getAuthenticatorAssuranceLevel (auth-js GoTrueClient.js): nextLevel is 'aal2' as soon as the
//     user has ONE factor with status 'verified'. Unverified (abandoned) enrolments never count.

export type AalLevel = 'aal1' | 'aal2' | null

export interface AmrEntry { method: string; timestamp: number }

/** Methods that prove possession of something a phishing page cannot replay later, or a code
 * from a device the owner holds. Password, email OTP, magic link and OAuth are deliberately absent:
 * those are exactly what Tycoon2FA-style relay kits steal. */
export const STRONG_METHODS: ReadonlySet<string> = new Set(['passkey', 'totp', 'mfa/totp', 'mfa/webauthn'])

/** Of the strong methods, the phishing-resistant ones (bound to the ariaos.site origin). */
export const PHISHING_RESISTANT_METHODS: ReadonlySet<string> = new Set(['passkey', 'mfa/webauthn'])

/** A step-up proof must be this fresh. 10 minutes: the research report's "~5–10 min" upper bound. */
export const STEPUP_MAX_AGE_SEC = 600
/** Clock skew tolerated for a timestamp that is slightly in the future (server vs Supabase). */
export const CLOCK_SKEW_SEC = 60

/** Decode a JWT payload WITHOUT verifying it. Only ever call this on a token the Supabase Auth
 * server has just accepted (getUser(token) succeeded) — this reads claims, it never trusts them. */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = String(token ?? '').split('.')
  if (parts.length !== 3) return null
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4))
    // atob, not Buffer: this also runs in middleware (edge runtime). Claims we read are ASCII.
    const json = atob(b64 + pad)
    const v = JSON.parse(json)
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function readAmr(claims: Record<string, unknown> | null): AmrEntry[] {
  const raw = claims?.amr
  if (!Array.isArray(raw)) return []
  return raw
    .filter((e): e is { method: unknown; timestamp: unknown } => !!e && typeof e === 'object')
    .map(e => ({ method: String(e.method ?? ''), timestamp: Number(e.timestamp) }))
    .filter(e => e.method && Number.isFinite(e.timestamp))
}

export function readAal(claims: Record<string, unknown> | null): AalLevel {
  const a = claims?.aal
  return a === 'aal1' || a === 'aal2' ? a : null
}

/**
 * The newest STRONG authentication in the token, if it happened within maxAgeSec of nowSec.
 * Returns the matching entry, or null. A strong entry older than the window does not count — a
 * session that did TOTP at 9am is not proof that the person holding it at 3pm is the owner.
 */
export function recentStrongAuth(
  amr: AmrEntry[], nowSec: number, maxAgeSec: number = STEPUP_MAX_AGE_SEC,
  allowed: ReadonlySet<string> = STRONG_METHODS,
): AmrEntry | null {
  let best: AmrEntry | null = null
  for (const e of amr) {
    if (!allowed.has(e.method)) continue
    const age = nowSec - e.timestamp
    if (age > maxAgeSec || age < -CLOCK_SKEW_SEC) continue
    if (!best || e.timestamp > best.timestamp) best = e
  }
  return best
}

/** Owners opt in. Once they have a verified factor, a password-only (aal1) session must finish the
 * second step before it reaches anything behind sign-in. No verified factor → no challenge. */
/**
 * The gate the middleware applies. Satisfied by an aal2 session (password + TOTP), OR by a session
 * that was signed in with a passkey: a passkey is a stronger proof than password + code (it cannot
 * be relayed by a phishing page), so making a passkey user also type a TOTP code adds friction and
 * no protection. Read from claims of a token Supabase has just accepted — never from user input.
 */
export function sessionSatisfiesMfa(claims: Record<string, unknown> | null, verifiedFactorCount: number): boolean {
  if (verifiedFactorCount <= 0) return true
  if (readAal(claims) === 'aal2') return true
  return readAmr(claims).some(e => PHISHING_RESISTANT_METHODS.has(e.method))
}

export function countVerifiedFactors(factors: Array<{ status?: string | null }> | null | undefined): number {
  return (factors ?? []).filter(f => f?.status === 'verified').length
}

export type StepUpMethod = 'passkey' | 'totp' | 'password'

/**
 * Which step-up methods this account may use. The rule the founder approved (19 Dec 2026):
 * strong auth when enrolled, password re-entry only when nothing stronger exists. Offering the
 * password to an account that HAS a passkey or authenticator would let anyone who phished the
 * password walk straight past the stronger factor — so it is withheld, not merely de-emphasised.
 */
export function allowedStepUpMethods(e: { verifiedTotp: number; passkeys: number }): StepUpMethod[] {
  const out: StepUpMethod[] = []
  if (e.passkeys > 0) out.push('passkey')
  if (e.verifiedTotp > 0) out.push('totp')
  if (out.length === 0) out.push('password')
  return out
}

/** redirectTo values are only ever same-site paths — never an absolute URL (open-redirect guard). */
export function safeRedirectPath(raw: string | null | undefined, fallback = '/dashboard'): string {
  const v = String(raw ?? '')
  // EXTERNAL-1 — browsers drop tabs and newlines inside an address, so "/<tab>/other.com" leaves the site too.
  if (!v.startsWith('/') || /[\u0000-\u001f\\]/.test(v) || v.startsWith('//')) return fallback
  return v
}
