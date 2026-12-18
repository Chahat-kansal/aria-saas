// AUTH-HARDEN-1 P2 — server-side passkey access (Supabase Auth admin API, service role).
//
// Read live 19 Dec 2026 (supabase.com/docs/guides/auth/passkeys → "Admin API"):
//   createClient(url, secretKey, { auth: { experimental: { passkey: true } } })
//   auth.admin.passkey.listPasskeys({ userId }) · auth.admin.passkey.deletePasskey({ userId, passkeyId })
// Passkeys are EXPERIMENTAL in Supabase ("the API may change without notice") and need
// @supabase/supabase-js ≥ 2.105.0 — pinned to ^2.105.1 by this sprint. Every passkey call in the
// app goes through this file or src/lib/auth/passkey-client.ts, so an API change is a two-file fix.
//
// A separate client (not supabaseAdmin) because the experimental flag is a constructor option, and
// switching it on for the shared admin client would put every admin call behind an opt-in flag.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let cached: SupabaseClient | null = null

function passkeyAdmin(): SupabaseClient {
  if (cached) return cached
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('passkey-admin: NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured')
  cached = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, experimental: { passkey: true } },
  })
  return cached
}

export interface PasskeyRow { id: string; friendly_name?: string | null; created_at?: string; last_used_at?: string | null }

/**
 * The user's passkeys. `disabled: true` means the project has passkeys switched OFF
 * (error code `passkey_disabled`) — then no passkey can be used to sign in either, so callers may
 * safely treat the count as 0. Any OTHER error is returned as an error: the caller must not guess.
 */
export async function listUserPasskeys(userId: string): Promise<
  { passkeys: PasskeyRow[]; disabled: boolean; error: string | null }
> {
  try {
    const { data, error } = await passkeyAdmin().auth.admin.passkey.listPasskeys({ userId })
    if (error) {
      const code = (error as { code?: string }).code
      if (code === 'passkey_disabled') return { passkeys: [], disabled: true, error: null }
      return { passkeys: [], disabled: false, error: error.message }
    }
    return { passkeys: (data ?? []) as PasskeyRow[], disabled: false, error: null }
  } catch (e) {
    return { passkeys: [], disabled: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export async function deleteUserPasskey(userId: string, passkeyId: string): Promise<{ error: string | null }> {
  try {
    const { error } = await passkeyAdmin().auth.admin.passkey.deletePasskey({ userId, passkeyId })
    return { error: error ? error.message : null }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}
