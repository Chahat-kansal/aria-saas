export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { issueStepupToken } from '@/lib/owner-app/decisions'
import { listUserPasskeys } from '@/lib/auth/passkey-admin'
import { logAuditEvent } from '@/lib/audit'
import { resolveOwnerBusinessId } from '@/lib/community/resolveOwnerBusinessId'
import {
  allowedStepUpMethods, decodeJwtPayload, readAal, readAmr, recentStrongAuth, type StepUpMethod,
} from '@/lib/auth/strong-auth'

// OWNER-APP PH-1 — money decisions require step-up auth before approve. Re-verifies the owner's
// real password via Supabase Auth's own signInWithPassword (reusing Supabase's existing auth
// mechanism, not new crypto) before issuing a token via the existing manager-token HMAC signer
// (src/lib/pos/manager-token.ts) — a genuine re-auth, not a rubber stamp.
//
// AUTH-HARDEN-1 P3 (19 Dec 2026) — the SAME route, extended (not forked). It is still the only place
// a step-up token is issued, and the token is unchanged. What changed is what it accepts:
//   • passkey — a fresh passkey ceremony run on a throwaway browser client; the browser sends the
//     resulting access token. Checked: Supabase accepts it (getUser), it is THIS user, and its amr
//     has method "passkey" within 10 minutes. Then that extra session is revoked at once.
//   • totp    — the owner just verified a code (mfa.challengeAndVerify) on their own session; the
//     server reads that session's token and requires aal2 + a "totp" amr entry within 10 minutes.
//   • password — the original check, byte-for-byte — but ONLY for an account with no passkey and no
//     verified authenticator. Once either exists, a password alone (what phishing kits steal) is
//     refused with 403 and the list of methods that will work.
// GET returns which methods this account may use, so the sheet shows the right one.
type Body = { method?: StepUpMethod; password?: string; access_token?: string }

async function methodsFor(userId: string, factors: Array<{ status?: string; factor_type?: string }> | undefined) {
  const verifiedTotp = (factors ?? []).filter(f => f.status === 'verified' && f.factor_type === 'totp').length
  const pk = await listUserPasskeys(userId)
  // If Supabase cannot say whether a passkey exists, fall back to what this route did before P3
  // (TOTP if enrolled, else password) rather than blocking every money approval. An attacker cannot
  // cause this lookup to fail, so it opens nothing to them; it is logged so it is never silent.
  if (pk.error) {
    console.error('[owner/decisions/stepup] passkey lookup failed — passkey status unknown', pk.error)
    return { degraded: true, methods: allowedStepUpMethods({ verifiedTotp, passkeys: 0 }) }
  }
  return { degraded: false, methods: allowedStepUpMethods({ verifiedTotp, passkeys: pk.passkeys.length }) }
}

async function audit(req: Request, supabase: ReturnType<typeof createServerSupabaseClient>, userId: string, method: StepUpMethod, passkeyStatusUnknown: boolean) {
  const businessId = await resolveOwnerBusinessId(supabase, userId)
  if (!businessId) return // a member without their own business: nothing of theirs to log into
  const { error } = await logAuditEvent(supabaseAdmin, {
    businessId, userId, action: 'security.step_up', resourceType: 'account', resourceId: userId,
    request: req, metadata: { method, passkey_status_unknown: passkeyStatusUnknown },
  })
  if (error) console.error('[owner/decisions/stepup] audit log failed', error)
}

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const m = await methodsFor(user.id, user.factors as Array<{ status?: string; factor_type?: string }> | undefined)
  return NextResponse.json({ methods: m.methods })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({})) as Body
  const method: StepUpMethod | null = body.method ?? (body.password ? 'password' : null)
  if (!method) return NextResponse.json({ error: 'password required' }, { status: 400 })

  const m = await methodsFor(user.id, user.factors as Array<{ status?: string; factor_type?: string }> | undefined)
  if (!m.methods.includes(method)) {
    return NextResponse.json({ error: 'method_not_allowed', methods: m.methods }, { status: 403 })
  }
  const nowSec = Math.floor(Date.now() / 1000)

  if (method === 'password') {
    if (!user.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const { password } = body
    if (!password) return NextResponse.json({ error: 'password required' }, { status: 400 })

    // A short-lived, unauthenticated client purely to exercise Supabase's own password check — never
    // persists a session, never touches the caller's real cookies.
    const authCheckClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    )
    const { error } = await authCheckClient.auth.signInWithPassword({ email: user.email, password })
    if (error) return NextResponse.json({ error: 'invalid_credentials' }, { status: 401 })
  } else if (method === 'totp') {
    // getUser() above already had Supabase accept this session's token; read its claims.
    const { data: { session } } = await supabase.auth.getSession()
    const claims = decodeJwtPayload(session?.access_token ?? '')
    const fresh = recentStrongAuth(readAmr(claims), nowSec, undefined, new Set(['totp', 'mfa/totp']))
    if (readAal(claims) !== 'aal2' || !fresh) return NextResponse.json({ error: 'totp_not_recent' }, { status: 401 })
  } else {
    const token = String(body.access_token ?? '')
    if (!token) return NextResponse.json({ error: 'access_token required' }, { status: 400 })
    const { data: pkData, error: pkErr } = await supabaseAdmin.auth.getUser(token)
    if (pkErr || !pkData?.user) return NextResponse.json({ error: 'invalid_passkey_proof' }, { status: 401 })
    if (pkData.user.id !== user.id) {
      // A valid passkey — for a DIFFERENT account. Revoke the stray session and refuse.
      const { error: soErr } = await supabaseAdmin.auth.admin.signOut(token, 'local')
      if (soErr) console.error('[owner/decisions/stepup] could not revoke mismatched proof session', soErr.message)
      return NextResponse.json({ error: 'passkey_wrong_account' }, { status: 401 })
    }
    const fresh = recentStrongAuth(readAmr(decodeJwtPayload(token)), nowSec, undefined, new Set(['passkey']))
    // The proof session exists only to carry this check. End it now, pass or fail.
    const { error: soErr } = await supabaseAdmin.auth.admin.signOut(token, 'local')
    if (soErr) console.error('[owner/decisions/stepup] could not revoke passkey proof session', soErr.message)
    if (!fresh) return NextResponse.json({ error: 'passkey_not_recent' }, { status: 401 })
  }

  await audit(req, supabase, user.id, method, m.degraded)
  return NextResponse.json({ stepup_token: issueStepupToken(user.id), method })
}

export const GET = withErrorCapture('owner/decisions/stepup', _GET)
export const POST = withErrorCapture('owner/decisions/stepup', _POST)
