// FIX-ROUND-8 P1 (phone audit 6, W1) — ONE answer to "can Shopfront connect on this deployment?".
// The connect route redirects to `?connected=shopfront_setup_needed` when SHOPFRONT_CLIENT_ID is unset,
// and /pos/import advertised "RECOMMENDED · one click" regardless. Both now read this. Server-only:
// it returns a boolean and never the value itself.
export function isShopfrontConfigured(): boolean {
  return !!process.env.SHOPFRONT_CLIENT_ID
}
