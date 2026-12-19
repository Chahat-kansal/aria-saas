// AUTH-HARDEN-1 P2 — browser-side passkey calls. Every passkey call in the browser goes through
// here (server side: passkey-admin.ts), so Supabase's experimental API is wrapped in ONE adapter.
//
// Read live 19 Dec 2026 (supabase.com/docs/guides/auth/passkeys): opt-in via
// createClient(..., { auth: { experimental: { passkey: true } } }); auth.registerPasskey() needs a
// signed-in, confirmed user; auth.signInWithPasskey() uses discoverable credentials (no email
// asked); auth.passkey.list(). Error codes: passkey_disabled, too_many_passkeys,
// webauthn_credential_exists, webauthn_credential_not_found, webauthn_challenge_not_found,
// webauthn_challenge_expired, webauthn_verification_failed (+ email_not_confirmed, user_banned).
//
// RELYING PARTY ID = "ariaos.site" — set in the Supabase dashboard, not in code. Passkeys are bound
// to it forever: changing it later "makes every existing passkey unusable" (same docs page).
import { createClient } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'

export function passkeysSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential === 'function'
}

/** Plain-English text for a passkey failure. Unknown codes get a generic line, never a raw code. */
export function describePasskeyError(err: unknown): string {
  const code = String((err as { code?: string } | null)?.code ?? '')
  switch (code) {
    case 'passkey_disabled': return 'Passkeys are not switched on for Aria yet.'
    case 'too_many_passkeys': return 'This account already has the most passkeys allowed. Remove one first.'
    case 'webauthn_credential_exists':
    case 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED': return 'This device already has a passkey for your account.'
    case 'webauthn_credential_not_found': return 'That passkey is not registered to an Aria account. Sign in with your password instead.'
    case 'webauthn_challenge_expired':
    case 'webauthn_challenge_not_found': return 'That took too long — try again.'
    case 'webauthn_verification_failed': return 'The passkey could not be verified — try again.'
    case 'ERROR_CEREMONY_ABORTED': return 'Cancelled.'
    case 'ERROR_INVALID_DOMAIN':
    case 'ERROR_INVALID_RP_ID': return 'Passkeys only work on ariaos.site. Check the address bar — if it is not ariaos.site, do not sign in.'
    case 'email_not_confirmed': return 'Confirm your email address first, then try again.'
    case 'user_banned': return 'This account is suspended. Contact Aria support.'
    default: return 'Passkey did not work on this device. Use your password instead.'
  }
}

function isCancel(err: unknown): boolean {
  const c = String((err as { code?: string } | null)?.code ?? '')
  const n = String((err as { name?: string } | null)?.name ?? '')
  return c === 'ERROR_CEREMONY_ABORTED' || n === 'NotAllowedError' || n === 'AbortError'
}

// FIX-SWEEP-B — `code` (additive) carries the raw error code so a screen can tell "switched off for Aria"
// (passkey_disabled — a project setting) from a real failure, without parsing the English message.
export type PasskeyResult<T> = { ok: true; data: T } | { ok: false; cancelled: boolean; message: string; code?: string }

/** The error code, if any (e.g. 'passkey_disabled'). */
export function passkeyErrorCode(err: unknown): string | undefined {
  const c = (err as { code?: unknown } | null)?.code
  return typeof c === 'string' && c ? c : undefined
}

/** Register a passkey for the signed-in user (main client — needs the current session). */
export async function registerPasskey(): Promise<PasskeyResult<{ id: string; friendly_name?: string | null }>> {
  const { data, error } = await supabase.auth.registerPasskey()
  if (error || !data) return { ok: false, cancelled: isCancel(error), message: describePasskeyError(error), code: passkeyErrorCode(error) }
  return { ok: true, data: { id: data.id, friendly_name: data.friendly_name ?? null } }
}

/** Sign in with a passkey (main client — the new session is written to the auth cookies). */
export async function signInWithPasskey(): Promise<PasskeyResult<{ userId: string }>> {
  const { data, error } = await supabase.auth.signInWithPasskey()
  if (error || !data?.session || !data.user) return { ok: false, cancelled: isCancel(error), message: describePasskeyError(error) }
  return { ok: true, data: { userId: data.user.id } }
}

export async function listMyPasskeys(): Promise<PasskeyResult<Array<{ id: string; friendly_name?: string | null; created_at?: string; last_used_at?: string | null }>>> {
  const { data, error } = await supabase.auth.passkey.list()
  if (error) return { ok: false, cancelled: false, message: describePasskeyError(error), code: passkeyErrorCode(error) }
  return { ok: true, data: (data ?? []) as Array<{ id: string; friendly_name?: string | null; created_at?: string; last_used_at?: string | null }> }
}

/**
 * Step-up proof (P3). Runs a passkey ceremony on a THROWAWAY client that never stores a session,
 * so the owner's real session and cookies are untouched. Returns the fresh access token, which the
 * server checks (same user, amr "passkey" within 10 minutes) and then revokes — the extra session
 * lives only for the length of that one request.
 */
export async function passkeyStepUpProof(): Promise<PasskeyResult<{ accessToken: string }>> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''
  const throwaway = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, experimental: { passkey: true } },
  })
  const { data, error } = await throwaway.auth.signInWithPasskey()
  if (error || !data?.session?.access_token) return { ok: false, cancelled: isCancel(error), message: describePasskeyError(error) }
  return { ok: true, data: { accessToken: data.session.access_token } }
}
