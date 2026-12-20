// FIX-SECURITY-LEFTOVERS-1 (20 Dec 2026) — ONE source for an OAuth redirect_uri, used by BOTH the
// initiator (authorize URL) and the callback (code exchange). OAuth providers require the two to be
// byte-identical; social/connect/tiktok built it from NEXT_PUBLIC_SITE_URL while
// social/callback/tiktok built it from NEXT_PUBLIC_APP_URL, so whenever those differed (or one was
// unset) TikTok rejected the exchange.
//
// Precedence: NEXT_PUBLIC_APP_URL (documented [REQUIRED] in .env.example, and the base every other
// social redirect_uri in this repo uses) → NEXT_PUBLIC_SITE_URL → the production origin the TikTok
// initiator already fell back to. Trailing slashes are stripped so "https://x/" + "/api/…" never
// yields "//api/…".
//
// The provider's developer portal must register exactly the value this returns.

const FALLBACK_ORIGIN = 'https://www.ariaos.site'

export function oauthRedirectOrigin(env: Record<string, string | undefined> = process.env): string {
  const raw = env.NEXT_PUBLIC_APP_URL || env.NEXT_PUBLIC_SITE_URL || FALLBACK_ORIGIN
  return raw.replace(/\/+$/, '')
}

/** `path` is the callback route, e.g. '/api/social/callback/tiktok'. */
export function oauthRedirectUri(path: string, env: Record<string, string | undefined> = process.env): string {
  return oauthRedirectOrigin(env) + (path.startsWith('/') ? path : '/' + path)
}

export const TIKTOK_CALLBACK_PATH = '/api/social/callback/tiktok'
