export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { listUserPasskeys, deleteUserPasskey } from '@/lib/auth/passkey-admin'
import { hasValidStepUp, stepUpRequired } from '@/lib/auth/step-up'

// AUTH-HARDEN-1 P2 — passkey bookkeeping for the signed-in owner.
//   POST   → after the browser registered a passkey: writes `security.passkey_changed` to the
//            activity log with the count READ BACK from Supabase Auth (never the client's claim).
//   DELETE → removes one of the CALLER'S OWN passkeys. A sign-in method change is a sensitive action,
//            so it needs a fresh step-up (header x-aria-stepup) — a stolen session cannot quietly
//            strip the owner's passkey. Removal goes through the admin API (scoped to this user id)
//            so the server, not the browser, decides whether it is allowed.
async function _POST(req: Request, _ctx: unknown, { userId, businessId }: BusinessContext) {
  const { passkeys, disabled, error } = await listUserPasskeys(userId)
  if (error) return NextResponse.json({ ok: false, error: 'passkey_lookup_failed' }, { status: 502 })
  const { error: logErr } = await logAuditEvent(supabaseAdmin, {
    businessId, userId, action: 'security.passkey_changed', resourceType: 'account', resourceId: userId,
    request: req, metadata: { change: 'added_or_listed', passkeys: passkeys.length, passkeys_switched_on: !disabled },
  })
  if (logErr) return NextResponse.json({ ok: false, error: 'log_failed' }, { status: 500 })
  return NextResponse.json({ ok: true, passkeys: passkeys.length })
}

async function _DELETE(req: Request, _ctx: unknown, { userId, businessId }: BusinessContext) {
  const id = new URL(req.url).searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'id required' }, { status: 400 })
  if (!hasValidStepUp(req, userId)) return stepUpRequired()

  const before = await listUserPasskeys(userId)
  if (before.error) return NextResponse.json({ error: 'passkey_lookup_failed' }, { status: 502 })
  // Ownership: the id must be one of THIS user's passkeys. The admin delete is also user-scoped,
  // but an explicit check gives a clean 404 instead of an opaque upstream error.
  if (!before.passkeys.some(p => p.id === id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })

  const { error } = await deleteUserPasskey(userId, id)
  if (error) return NextResponse.json({ error: 'delete_failed' }, { status: 502 })

  const { error: logErr } = await logAuditEvent(supabaseAdmin, {
    businessId, userId, action: 'security.passkey_changed', resourceType: 'account', resourceId: userId,
    request: req, metadata: { change: 'removed', passkey_id: id, passkeys: before.passkeys.length - 1 },
  })
  if (logErr) console.error('[account/security/passkeys] audit log failed after delete', logErr)
  return NextResponse.json({ ok: true, passkeys: before.passkeys.length - 1 })
}

export const POST = withBusinessContext('account/security/passkeys', _POST)
export const DELETE = withBusinessContext('account/security/passkeys', _DELETE)
