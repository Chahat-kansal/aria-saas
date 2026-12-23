/**
 * TEAM-3 — who is asking, and are they allowed. The one gate for owner-side team routes.
 *
 * The owner may do everything. A staff member may do only what the owner has switched on for them (person-hr.ts), every one
 * OFF by default. This is enforced here, in the server route, never by loosening a database rule: the route checks the person
 * and then writes with the service client. Every use by a manager is written to audit_logs BEFORE the action, with who and
 * when; if that record cannot be written the action is refused. A manager can never act on their own pay, leave or timesheet.
 */
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getBid } from '@/lib/auth/get-bid'
import { logAuditEvent } from '@/lib/audit'
import { PERMISSION_WORDS, readHr, type Permission } from './person-hr'

export type TeamActor =
  | { kind: 'owner'; userId: string; businessId: string; staffId: null; name: string; permissions: readonly Permission[] }
  | { kind: 'manager'; userId: string; businessId: string; staffId: string; name: string; permissions: readonly Permission[] }

export async function resolveTeamActor(): Promise<TeamActor | null> {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const bid = await getBid(supabase, user.id)
  if (bid) {
    const { data: own, error } = await supabaseAdmin.from('businesses').select('id').eq('id', bid).eq('user_id', user.id).limit(1).maybeSingle()
    if (error) throw new Error('businesses read failed: ' + error.message)
    if (own) return { kind: 'owner', userId: user.id, businessId: bid, staffId: null, name: 'Owner', permissions: [] }
  }
  const { data: sm, error: smErr } = await supabaseAdmin.from('staff_members').select('id,business_id,first_name,last_name,custom_fields,status,portal_enabled').eq('user_id', user.id).in('status', ['active', 'probation']).limit(1).maybeSingle()
  if (smErr) throw new Error('staff_members read failed: ' + smErr.message)
  const m = sm as { id: string; business_id: string | null; first_name: string; last_name: string; custom_fields: unknown; portal_enabled: boolean | null } | null
  if (!m?.business_id || !m.portal_enabled) return null
  return { kind: 'manager', userId: user.id, businessId: m.business_id, staffId: m.id, name: `${m.first_name} ${m.last_name}`.trim(), permissions: readHr(m.custom_fields).permissions }
}

export const may = (a: TeamActor, p: Permission): boolean => a.kind === 'owner' || a.permissions.includes(p)
/** True when a manager is trying to act on their own record. The owner is never "their own" staff record. */
export const isOwn = (a: TeamActor, staffId: string | null | undefined): boolean => a.kind === 'manager' && !!staffId && a.staffId === staffId

export const deny = (error: string, status = 403) => NextResponse.json({ error }, { status })
export const OWN_RECORD = 'You cannot do this for yourself. Ask the owner.'

/** The owner, or a staff member holding `permission`. `null` permission = the owner only. */
export async function teamGate(permission: Permission | null): Promise<{ actor: TeamActor } | { denied: NextResponse }> {
  const actor = await resolveTeamActor()
  if (!actor) return { denied: deny('Unauthorized', 401) }
  if (actor.kind === 'owner') return { actor }
  if (permission && actor.permissions.includes(permission)) return { actor }
  return { denied: deny(permission ? `The owner has not let you ${PERMISSION_WORDS[permission].toLowerCase()}.` : 'Only the owner can do this.') }
}

/**
 * Record a manager's use of a permission. Call it before the write. Returns a refusal when it could not be recorded.
 * The owner's own actions are not written here: they already own the record.
 */
export async function logTeamUse(a: TeamActor, permission: Permission, what: string, resource: { type: string; id?: string | null } = { type: 'team' }, extra: Record<string, unknown> = {}): Promise<NextResponse | null> {
  if (a.kind !== 'manager') return null
  const { error } = await logAuditEvent(supabaseAdmin, {
    businessId: a.businessId, userId: a.userId, action: 'team.permission_used', resourceType: resource.type, resourceId: resource.id ?? undefined,
    metadata: { ...extra, permission, what, by_staff_member_id: a.staffId, by_name: a.name },
  })
  return error ? deny('This could not be recorded, so it was not done. Try again.', 500) : null
}
