// AUTH-HARDEN-1 — the server-side gate for sensitive actions. It VERIFIES a step-up token; it does
// not issue one. Issuance stays in ONE place, api/owner/decisions/stepup (extended in P3 to accept a
// passkey or TOTP, and to refuse a password once either is enrolled) — never forked.
//
// The token is the existing 60-second HMAC token (owner-app/decisions.ts → pos/manager-token.ts)
// bound to the user id. A route that needs step-up reads it from the `x-aria-stepup` header and,
// when it is missing or stale, answers 428 { error: 'step_up_required' } — the same status and body
// the decisions route has returned since OWNER-APP PH-1, so one client handler serves both.
import { NextResponse } from 'next/server'
import { verifyStepupToken } from '@/lib/owner-app/decisions'
import { STEPUP_HEADER } from '@/lib/auth/step-up-header'

export { STEPUP_HEADER }

export function hasValidStepUp(req: Request, userId: string): boolean {
  const token = req.headers.get(STEPUP_HEADER)
  if (!token) return false
  try {
    return verifyStepupToken(token, userId)
  } catch {
    // MANAGER_TOKEN_SECRET unset → no token can be valid. Fail closed.
    return false
  }
}

export function stepUpRequired(): NextResponse {
  return NextResponse.json({ error: 'step_up_required' }, { status: 428 })
}
