export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateOptionalBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { SIGN_IN_ALERT_KIND } from '@/lib/security/sign-in-watch'

// AUTH-HARDEN-1 P5 — the one-tap "Not me" answer to SCAM-3's "New sign-in — was this you?" card.
//   1. Signs out EVERY OTHER session of this account, now (Supabase signOut scope 'others' on the
//      caller's own session — docs: supabase.com/docs/guides/auth/signout). The device the owner is
//      holding stays signed in so they can finish the job.
//   2. Closes the card as declined ('rejected' — in aria_autopilot_actions_status_check), only if it
//      is this business's own pending sign-in alert.
//   3. Logs `security.not_me` to the owner's activity log.
//   4. Sends the owner straight to "change password" — the intruder may know it, and signing them
//      out does not stop them signing back in with it.
// Not step-up gated: it only ever REMOVES access, and it has to work when the owner is panicking.
// Owner-only (withBusinessContext → resolveOwnerBusinessId): a manager cannot trigger it.

const Body = z.object({ decision_id: z.string().uuid().optional() })

const NOT_ME_NEXT = '/profile?not_me=1#password'

async function _POST(req: Request, _ctx: unknown, { supabase, userId, businessId }: BusinessContext) {
  const parsed = await validateOptionalBody(req, Body)
  if ('error' in parsed) return parsed.error
  const decisionId = parsed.data.decision_id ?? null

  const { error: soErr } = await supabase.auth.signOut({ scope: 'others' })
  if (soErr) return NextResponse.json({ error: 'sign_out_failed' }, { status: 502 })

  let closed = false
  if (decisionId) {
    const { data, error } = await supabaseAdmin
      .from('aria_autopilot_actions')
      .update({ status: 'rejected' })
      .eq('id', decisionId)
      .eq('business_id', businessId)
      .eq('kind', SIGN_IN_ALERT_KIND)
      .eq('status', 'pending')
      .select('id')
    if (error) console.error('[security/not-me] could not close the sign-in card', error.message)
    closed = !error && (data ?? []).length > 0
  }

  const { error: logErr } = await logAuditEvent(supabaseAdmin, {
    businessId, userId, action: 'security.not_me', resourceType: 'account', resourceId: userId,
    request: req, metadata: { decision_id: decisionId, other_sessions_signed_out: true, card_closed: closed },
  })
  if (logErr) console.error('[security/not-me] audit log failed', logErr)

  return NextResponse.json({ ok: true, card_closed: closed, next: NOT_ME_NEXT })
}

export const POST = withBusinessContext('security/not-me', _POST)
