import { NextResponse } from 'next/server'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { resolveMembership } from '@/lib/access/membership'
/** MS-MONEY (M93d) — signed in, and the owner of this very business. A manager is turned away. */
export async function ownerDoor(id: string | null | undefined) {
  const c = await ownerRouteContext(id); if (!c.ok) return c
  return (await resolveMembership(c.userId, c.businessId))?.is_owner ? c : { ok: false as const, res: NextResponse.json({ error: 'Only the owner can do this.' }, { status: 403 }) }
}
