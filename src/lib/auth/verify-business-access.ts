import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { OWNER_PAGE_ROLES } from '@/lib/auth/get-bid'

/**
 * Authorization gate for /api/pos/* routes that accept a client-supplied
 * business_id. Confirms the authenticated user is a member of that business via
 * the live membership tables:
 *   - businesses          (owner: user_id ↔ id)
 *   - pos_users           (user_id | auth_user_id ↔ business_id)
 *
 * Mirrors the verifyCronAuth approach (SEC-1): returns a Response to short-circuit
 * the handler, or null when access is granted. Returning (rather than throwing)
 * guarantees the correct status code whether or not the route is wrapped in
 * withErrorCapture — a thrown Response would become a 500 on unwrapped routes.
 *
 * Fails closed: missing user → 401, missing business_id → 400, no membership
 * row OR a query error → 403 (never assume the membership query succeeded — RULE 11).
 *
 * Usage:
 *   const denied = await verifyBusinessAccess(user.id, businessId)
 *   if (denied) return denied
 */
export async function verifyBusinessAccess(
  userId: string | null | undefined,
  businessId: string | null | undefined,
): Promise<NextResponse | null> {
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!businessId) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  // Primary: the user OWNS the business. (LIVE-REPAIR-5 — this used to accept a user_active_business
  // row as membership, but that row is written from the browser and its RLS only checks user_id, so
  // anyone could point it at any business and pass this gate.)
  const { data: owned, error: ownErr } = await supabaseAdmin
    .from('businesses')
    .select('id')
    .eq('id', businessId)
    .eq('user_id', userId)
    .maybeSingle()
  if (ownErr) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (owned) return null

  // Secondary membership: pos_users (auth linkage is user_id or auth_user_id)
  const { data: pu, error: puErr } = await supabaseAdmin
    .from('pos_users')
    .select('id')
    .eq('business_id', businessId)
    .eq('is_active', true) // SHOP-WALL — someone removed from the team is no longer a member
    .in('role', [...OWNER_PAGE_ROLES]) // ROLE-WALL — nor is a cashier an owner-page user
    .or(`user_id.eq.${userId},auth_user_id.eq.${userId}`)
    .limit(1)
    .maybeSingle()
  if (puErr) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (pu) return null

  return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
}
