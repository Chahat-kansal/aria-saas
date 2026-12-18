export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { countVerifiedFactors } from '@/lib/auth/strong-auth'

// AUTH-HARDEN-1 P1 — writes an authenticator change into the owner's activity log (SCAM-4 feed).
// The browser only says "something changed"; WHAT is recorded is read back from Supabase Auth
// (getUser → user.factors), so a forged call can only ever log the account's true state.
async function _POST(req: Request, _ctx: unknown, { supabase, userId, businessId }: BusinessContext) {
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const verified = countVerifiedFactors(user.factors as Array<{ status?: string }> | undefined)
  const { error: logErr } = await logAuditEvent(supabaseAdmin, {
    businessId, userId, action: 'security.mfa_changed', resourceType: 'account', resourceId: userId,
    request: req, metadata: { verified_authenticators: verified },
  })
  if (logErr) return NextResponse.json({ ok: false, error: 'log_failed' }, { status: 500 })
  return NextResponse.json({ ok: true, verified_authenticators: verified })
}

export const POST = withBusinessContext('account/security/mfa-changed', _POST)
