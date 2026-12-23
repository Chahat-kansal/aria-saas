/**
 * TEAM-2 — "is this the owner?" as plain data, for the team routes only an owner may use. The rule itself (owner, granted manager, till
 * login) lives in ONE place, team-actor.ts; this only puts its answer in the shape these routes and the chat read. Server only.
 */
import { OWNER_ONLY, resolveTeamActor } from './team-actor'

export type OwnerCheck = { ok: true; user_id: string; business_id: string } | { ok: false; status: 401 | 403 | 400; error: string }

export async function requireOwner(): Promise<OwnerCheck> {
  const a = await resolveTeamActor()
  if (!a) return { ok: false, status: 401, error: 'Unauthorized' }
  if (a === 'no_business') return { ok: false, status: 400, error: 'No business' }
  if (a === 'not_owner' || a.kind !== 'owner') return { ok: false, status: 403, error: OWNER_ONLY }
  return { ok: true, user_id: a.userId, business_id: a.businessId }
}
