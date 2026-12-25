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
import { signedOut } from './app-access'
import { PERMISSION_WORDS, readHr, type Permission } from './person-hr'

export type TeamActor =
  | { kind: 'owner'; userId: string; businessId: string; staffId: null; name: string; permissions: readonly Permission[] }
  | { kind: 'manager'; userId: string; businessId: string; staffId: string; name: string; permissions: readonly Permission[] }

/**
 * null = nobody signed in. 'no_business' = signed in with nothing to do with any business. 'not_owner' = a till login of a
 * business: it may sell and clock people on through the till's own routes, and is refused by every route that asks here
 * (founder, 23 Dec 2026: only the business owner changes pay, approves leave, checks certificates and edits rosters).
 */
export async function resolveTeamActor(): Promise<TeamActor | 'no_business' | 'not_owner' | null> {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const bid = await getBid(supabase, user.id)
  if (bid) {
    const { data: own, error } = await supabaseAdmin.from('businesses').select('id').eq('id', bid).eq('user_id', user.id).limit(1).maybeSingle()
    if (error) throw new Error('businesses read failed: ' + error.message)
    if (own) return ownerActor(user.id, bid)
  }
  // Not the owner. getBid also answers for a till login (pos_users): that is not the owner, and gets in only as a staff member
  // the owner has given a permission to.
  const staff = await staffActor(user.id)
  if (staff) return staff
  return bid ? 'not_owner' : 'no_business'
}

export const ownerActor = (userId: string, businessId: string): TeamActor => ({ kind: 'owner', userId, businessId, staffId: null, name: 'Owner', permissions: [] })

/** The staff record behind a login, as a manager with whatever the owner has switched on (possibly nothing). */
async function staffActor(userId: string): Promise<TeamActor | null> {
  const { data: sm, error: smErr } = await supabaseAdmin.from('staff_members').select('id,business_id,first_name,last_name,custom_fields,status,portal_enabled').eq('user_id', userId).in('status', ['active', 'probation']).limit(1).maybeSingle()
  if (smErr) throw new Error('staff_members read failed: ' + smErr.message)
  const m = sm as { id: string; business_id: string | null; first_name: string; last_name: string; custom_fields: unknown; portal_enabled: boolean | null } | null
  if (!m?.business_id || !m.portal_enabled || await signedOut(m.custom_fields, createServerSupabaseClient)) return null   // TEAM-8 S3 — a lost phone
  return { kind: 'manager', userId, businessId: m.business_id, staffId: m.id, name: `${m.first_name} ${m.last_name}`.trim(), permissions: readHr(m.custom_fields).permissions }
}

/**
 * For a route that checks for the owner ITSELF and keeps doing so: call this only when that check found no business.
 * null = this login is not a staff member (answer as the route always did). Otherwise the manager, or the refusal to send.
 */
export async function managerFor(userId: string, permission: Permission): Promise<{ actor: TeamActor } | { denied: NextResponse } | null> {
  const a = await staffActor(userId)
  if (!a) return null
  return a.permissions.includes(permission) ? { actor: a } : { denied: deny(`The owner has not let you ${PERMISSION_WORDS[permission].toLowerCase()}.`) }
}

export const may = (a: TeamActor, p: Permission): boolean => a.kind === 'owner' || a.permissions.includes(p)
/** True when a manager is trying to act on their own record. The owner is never "their own" staff record. */
export const isOwn = (a: TeamActor, staffId: string | null | undefined): boolean => a.kind === 'manager' && !!staffId && a.staffId === staffId

export const deny = (error: string, status = 403) => NextResponse.json({ error }, { status })
export const OWNER_ONLY = 'Only the owner can do this.'
export const OWN_RECORD = 'You cannot do this for yourself. Ask the owner.'

/** The business owner, or a staff member holding `permission`. `null` = the business owner only. A till login never passes. */
export async function teamGate(permission: Permission | null): Promise<{ actor: TeamActor } | { denied: NextResponse }> {
  const actor = await resolveTeamActor()
  if (!actor) return { denied: deny('Unauthorized', 401) }
  if (actor === 'no_business') return { denied: deny('No business', 400) }
  if (actor === 'not_owner') return { denied: deny(OWNER_ONLY) }
  if (actor.kind === 'owner') return { actor }
  if (permission && actor.permissions.includes(permission)) return { actor }
  return { denied: deny(permission ? `The owner has not let you ${PERMISSION_WORDS[permission].toLowerCase()}.` : OWNER_ONLY) }
}

/** teamGate(null) in the shape an existing owner route used: the owner's id, business and own session client. */
export async function ownerRoute(): Promise<{ user: { id: string; email?: string }; bid: string; db: SessionDb } | { denied: NextResponse }> {
  const g = await teamGate(null)
  if ('denied' in g) return g
  const db = createServerSupabaseClient(), { data: { user } } = await db.auth.getUser()
  return { user: { id: g.actor.userId, email: user?.email ?? undefined }, bid: g.actor.businessId, db }
}

type SessionDb = ReturnType<typeof createServerSupabaseClient>
/**
 * teamGate for a route that already existed. The owner gets exactly what they had: the same answers and their own session
 * client. A staff member holding `permission` gets the service client, so every query after this MUST be scoped by `bid`.
 */
export async function routeGate(permission: Permission): Promise<{ actor: TeamActor; user: { id: string }; bid: string; db: SessionDb } | { denied: NextResponse }> {
  const g = await teamGate(permission)
  if ('denied' in g) return g
  const db = g.actor.kind === 'manager' ? (supabaseAdmin as unknown as SessionDb) : createServerSupabaseClient()
  return { actor: g.actor, user: { id: g.actor.userId }, bid: g.actor.businessId, db }
}

const PAY_KEYS = new Set(['pay_cents', 'cost_cents', 'total_cost_cents', 'pay_rate_cents', 'total_pay_cents', 'hourly_rate_cents', 'overtime_cents', 'base_rate_cents', 'hourly_rate', 'worked_cents'])
/** What a manager without "see pay rates" is sent: the same shape with every wage figure blanked. The owner's copy is untouched. */
export function hidePay<T>(a: TeamActor, value: T): T {
  if (may(a, 'see_pay_rates')) return value
  const walk = (v: unknown): unknown => Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, PAY_KEYS.has(k) ? null : walk(x)])) : v
  return walk(value) as T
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
