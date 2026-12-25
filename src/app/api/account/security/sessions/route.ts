export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { resolveOwnerBusinessId } from '@/lib/community/resolveOwnerBusinessId'
import { decodeJwtPayload } from '@/lib/auth/strong-auth'
import { isRpcMissing, sessionsToView, sightingsToView, type SessionRow, type SightingRow } from '@/lib/security/sessions'
import { readUserSessions } from '@/lib/security/sessions-load'
import { deviceKey, parseDevice, locationKey, readGeo } from '@/lib/security/sign-in-watch'

// AUTH-HARDEN-1 P4 — the signed-in user's own devices and sessions.
//   GET    → live sessions (needs the PARKED DDL in docs/aria/DDL-AUTH-HARDEN-1.sql), or — until
//            then — the devices this account has been SEEN on (SCAM-3 sightings), clearly labelled.
//   POST   → "sign out everywhere else": Supabase signOut({ scope: 'others' }) on THIS session
//            (docs: 'others' terminates all but the current session — supabase.com/docs/guides/auth/signout).
//   DELETE → sign out ONE session by id (needs the DDL; 501 not_enabled until then).
// Every call acts only on the caller's own user id, resolved from the verified session — the id is
// never taken from the request. Protective actions: deliberately NOT step-up gated.

async function ctx() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: { session } } = await supabase.auth.getSession()
  const sid = decodeJwtPayload(session?.access_token ?? '')?.session_id
  return { supabase, user, currentSessionId: typeof sid === 'string' ? sid : null }
}

async function audit(req: Request, supabase: ReturnType<typeof createServerSupabaseClient>, userId: string, metadata: Record<string, unknown>) {
  const businessId = await resolveOwnerBusinessId(supabase, userId)
  if (!businessId) return
  const { error } = await logAuditEvent(supabaseAdmin, {
    businessId, userId, action: 'security.signed_out_others', resourceType: 'account', resourceId: userId, request: req, metadata,
  })
  if (error) console.error('[account/security/sessions] audit log failed', error)
}

async function _GET(req: Request) {
  const c = await ctx()
  if (!c) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data, error } = await readUserSessions(c.user.id)
  if (!error) {
    return NextResponse.json({ source: 'sessions', devices: sessionsToView((data ?? []) as SessionRow[], c.currentSessionId) })
  }
  if (!isRpcMissing(error)) return NextResponse.json({ error: 'sessions_unavailable' }, { status: 502 })

  const since = new Date(Date.now() - 90 * 86_400_000).toISOString()
  const { data: rows, error: sErr } = await supabaseAdmin
    .from('audit_logs')
    .select('created_at, metadata, ip_address')
    .eq('user_id', c.user.id)
    .eq('action', 'auth.session_seen')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(500)
  if (sErr) return NextResponse.json({ error: 'sessions_unavailable' }, { status: 502 })
  // FIX-ROUND-5 P6 (U8) — mark the device making this request, from the same keys the beacon records.
  const current = { device_key: deviceKey(parseDevice(req.headers.get('user-agent'))), location_key: locationKey(readGeo(req.headers)) }
  return NextResponse.json({ source: 'sightings', devices: sightingsToView((rows ?? []) as SightingRow[], current) })
}

async function _POST(req: Request) {
  const c = await ctx()
  if (!c) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { error } = await c.supabase.auth.signOut({ scope: 'others' })
  if (error) return NextResponse.json({ error: 'sign_out_failed' }, { status: 502 })
  await audit(req, c.supabase, c.user.id, { scope: 'others' })
  return NextResponse.json({ ok: true })
}

async function _DELETE(req: Request) {
  const c = await ctx()
  if (!c) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = new URL(req.url).searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'id required' }, { status: 400 })
  if (id === c.currentSessionId) return NextResponse.json({ error: 'this_session', reason: 'Use Sign out for this device.' }, { status: 400 })

  const { data, error } = await supabaseAdmin.rpc('aria_revoke_user_session', { p_user_id: c.user.id, p_session_id: id })
  if (error) {
    if (isRpcMissing(error)) return NextResponse.json({ error: 'not_enabled' }, { status: 501 })
    return NextResponse.json({ error: 'revoke_failed' }, { status: 502 })
  }
  if (Number(data) < 1) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  await audit(req, c.supabase, c.user.id, { scope: 'one', session_id: id })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('account/security/sessions', _GET)
export const POST = withErrorCapture('account/security/sessions', _POST)
export const DELETE = withErrorCapture('account/security/sessions', _DELETE)
