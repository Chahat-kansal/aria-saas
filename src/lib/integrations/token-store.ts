import { supabaseAdmin } from '@/lib/supabase-admin'
import { decryptFieldSafe, encryptFieldSafe } from '@/lib/encryption'
import { TOKEN_KEY_MISSING, TOKEN_KEY_MISSING_TEXT } from './token-key'

/**
 * M80 — a sign-in token for another service, as it is kept in our own tables (businesses.xero_*,
 * lightspeed_connections, shopify_connections, social_connections, aria_influencer_config).
 * One lock for all of them: src/lib/encryption.ts, the one Square, Slack and Facebook already use.
 *
 *   sealNewToken      a NEW sign-in. No key set up = it throws, and nothing is saved.
 *   sealRenewedToken  the next token of a connection that already exists. Xero spends the old one the
 *                     moment it gives a new one, so refusing to keep it would break a working connection:
 *                     with no key it is kept in the form the connection already had.
 *   openTokens        reads both forms, and re-saves one found unlocked, locked, the time it is used.
 *
 * Nothing here logs, returns in an error, or puts in a web address, any part of a token.
 */

export { TOKEN_KEY_MISSING, TOKEN_KEY_MISSING_TEXT }

export class TokenKeyMissing extends Error {
  constructor() { super(TOKEN_KEY_MISSING_TEXT); this.name = 'TokenKeyMissing' }
}

/** Is there a usable key? 32 bytes written as hex; Buffer.from() turns anything else into a short or empty key without a word. */
export function tokensCanBeLocked(): boolean {
  return /^[0-9a-f]{64,}$/i.test(process.env.ARIA_MASTER_ENCRYPTION_KEY ?? '')
}

export function sealNewToken(token: string | null | undefined, businessId: string): string | null {
  if (!tokensCanBeLocked()) throw new TokenKeyMissing()
  return encryptFieldSafe(token, businessId)
}

export function sealRenewedToken(token: string | null | undefined, businessId: string): string | null {
  return tokensCanBeLocked() ? encryptFieldSafe(token, businessId) : (token || null)
}

// encryptField's own shape is hex:hex:hex. No token these services issue contains two colons.
const LOCKED = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i

type Table = 'businesses' | 'lightspeed_connections' | 'shopify_connections' | 'social_connections' | 'aria_influencer_config'

/**
 * The tokens of one row, open and ready to use. `where` names the row (never a token: a filter travels in
 * the address of the request). One still saved unlocked is re-saved locked. The write only lands on a value that is
 * still unlocked, so it cannot undo a renewal made in between, and a failure never stops the call in hand.
 */
export async function openTokens<K extends string>(
  table: Table, where: Record<string, string>, businessId: string, stored: Record<K, unknown>,
): Promise<Record<K, string | null>> {
  const out = {} as Record<K, string | null>
  for (const col of Object.keys(stored) as K[]) {
    const raw = typeof stored[col] === 'string' ? stored[col] as string : null
    out[col] = decryptFieldSafe(raw, businessId)
    if (!raw || LOCKED.test(raw) || !tokensCanBeLocked()) continue
    try {
      const { error } = await supabaseAdmin.from(table)
        .update({ [col]: encryptFieldSafe(raw, businessId) } as never).match(where).not(col, 'like', '%:%:%')
      if (error) console.error(`[token-store] ${table}.${col} not re-saved locked:`, error.code ?? 'write failed')
    } catch { console.error(`[token-store] ${table}.${col} not re-saved locked`) }
  }
  return out
}

/** The name Aria's own token is locked under: it belongs to no shop. */
export const ARIA_OWN = 'aria-own-account'

/** One business's Xero tokens. */
export function openXero(biz: { id: string; xero_access_token?: unknown; xero_refresh_token?: unknown }) {
  return openTokens('businesses', { id: biz.id }, biz.id, {
    xero_access_token: biz.xero_access_token, xero_refresh_token: biz.xero_refresh_token,
  })
}
