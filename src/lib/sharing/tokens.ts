// PARITY-9 — share tokens. The token is 32 random bytes (256 bits, base64url) and is shown to the
// owner exactly once; only its SHA-256 is stored (aria_shares.token_sha256, CHECK ^[0-9a-f]{64}$). A
// leaked database row therefore never opens a share, and guessing is not a practical attack.

import { createHash, randomBytes } from 'node:crypto'

export function newShareToken(): string {
  return randomBytes(32).toString('base64url')
}

/** Token shape: exactly what newShareToken produces. Anything else is rejected before any lookup. */
export function isShareTokenShape(t: unknown): t is string {
  return typeof t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(t)
}

export function hashShareToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}
