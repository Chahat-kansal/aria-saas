// FIX-ROUND-5 P3 — the ONE way a dashboard builds the in-store QR / poster URL.
//
// The kiosk only starts a customer session from a token: /in-store/<id>(/welcome)?t=<token> redirects
// to /api/public/instore/session, which redeems it with validateToken() (lib/kiosk/tokens.ts — active,
// unexpired, this business) and sets the signed cookie. A URL WITHOUT ?t= lands on "Scan the QR
// in-store" — so a QR that encodes the bare URL points at itself. The In-store page's poster did exactly
// that; the Share page did it whenever the token failed to load.
//
// Tokens are issued by ensureActiveToken() via GET /api/dashboard/kiosk-share (owner-scoped). This
// helper never invents one: no token → null, and the caller shows an honest "couldn't make today's
// code" state instead of a QR that cannot work.

import { PUBLIC_ORIGIN } from '@/lib/public/site-url'

export const KIOSK_APP_ORIGIN = PUBLIC_ORIGIN

export function kioskEntryUrl(businessId: string | null | undefined, token: string | null | undefined): string | null {
  if (!businessId || !token) return null
  return `${KIOSK_APP_ORIGIN}/in-store/${businessId}/welcome?t=${encodeURIComponent(token)}`
}
