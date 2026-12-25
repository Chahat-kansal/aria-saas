/**
 * TEAM-8 S3 — a lost phone. Two facts, both on the person's own staff record, which a staff login cannot write:
 *   portal_enabled               the owner's switch. Off = every staff address refuses them at the next request, and the calendar link stops.
 *   custom_fields.access.out_at  "signed out everywhere" at this moment. A login that began before it is refused for good, even after the owner
 *                                switches access back on: the lost phone stays out and the new one signs in.
 * When a login began is in its own token (`amr`, written by Supabase Auth and kept when the token is refreshed). Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { decodeJwtPayload, readAmr } from '@/lib/auth/strong-auth'
import { changeOwn } from './own-fields'

type Session = { auth: { getSession: () => Promise<{ data: { session: { access_token?: string } | null }; error: { message: string } | null }> } }
export const outAt = (customFields: unknown): number | null => {
  const at = Date.parse(String((customFields as { access?: { out_at?: unknown } } | null)?.access?.out_at ?? ''))
  return Number.isNaN(at) ? null : at
}
/** Unix seconds this login began: the first way in, not a later second step. Falls back to when the token was made. */
export function beganAt(token: string | null | undefined): number | null {
  const claims = decodeJwtPayload(token ?? ''), ways = readAmr(claims).map(a => a.timestamp), iat = Number(claims?.iat)
  return ways.length ? Math.min(...ways) : Number.isFinite(iat) && iat > 0 ? iat : null
}
/** Is this login from before they were signed out everywhere? The token is only read when there is a moment to compare it with. */
export async function signedOut(customFields: unknown, db: () => Session): Promise<boolean> {
  const out = outAt(customFields)
  if (out === null) return false
  const { data, error } = await db().auth.getSession()
  if (error) console.error('[app-access] this login could not be read, so it is refused:', error.message)
  const began = beganAt(data.session?.access_token)
  return began === null || began < Math.floor(out / 1000)
}

/** Every phone this person is signed in on is refused from now, and their calendar link stops: it opens without signing in. */
export async function signOutEverywhere(businessId: string, staffId: string, now = new Date()): Promise<string | null> {
  return await changeOwn(businessId, staffId, () => ({ json: { access: { out_at: now.toISOString() }, calendar: null } })) ?? await endOldSessions(businessId, staffId, now)
}
/** The older sign-in by emailed code keeps its own sessions. */
async function endOldSessions(businessId: string, staffId: string, now: Date): Promise<string | null> {
  const { error } = await supabaseAdmin.from('staff_portal_sessions').update({ revoked_at: now.toISOString() }).eq('staff_member_id', staffId).eq('business_id', businessId).is('revoked_at', null)
  if (error) console.error('[app-access] older sign-ins not closed:', error.message)
  return error ? 'Almost done, but an older sign-in could not be closed. Try again.' : null
}

export type AccessResult = { ok: true; on: boolean } | { ok: false; error: string; status: number }
const no = (error: string, status = 409): AccessResult => ({ ok: false, error, status })
export async function setAppAccess(businessId: string, staffId: string, on: boolean, now = new Date()): Promise<AccessResult> {
  const err = await changeOwn(businessId, staffId, (_json, row) => {
    if (!on) return { json: { access: { out_at: now.toISOString() }, calendar: null }, columns: { portal_enabled: false } }
    if (row.status !== 'active') return 'They are not on the active team. Change that first.'
    if (!row.user_id) return 'They have not set up their login yet. Send them an invite.'
    return { columns: { portal_enabled: true } }
  }, 'user_id,status,portal_enabled')
  if (err) return /not found/.test(err) ? no('That person is not on your team.', 404) : no(err)
  if (on) return { ok: true, on }
  // An invite still open would let them straight back in.
  const [inv, old] = await Promise.all([
    supabaseAdmin.from('staff_invites').update({ status: 'expired' }).eq('staff_member_id', staffId).eq('business_id', businessId).in('status', ['pending', 'sent']),
    endOldSessions(businessId, staffId, now),
  ])
  if (inv.error) console.error('[app-access] open invites not closed:', inv.error.message)
  return inv.error || old ? no('Access is off, but an older invite or sign-in could not be closed. Press it again.', 500) : { ok: true, on }
}
