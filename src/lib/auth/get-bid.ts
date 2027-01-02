import type { createServerSupabaseClient } from '@/lib/supabase-server'

// SECURITY-P2 M-14 — canonical replacement for the getBid()/getBiz() helper independently
// copy-pasted into 362 route files (verified count, audit's original ~250 estimate was low).
// Same resolution order every copy used: user_active_business.business_id first, then the
// oldest active businesses row owned by the user. A future discrepancy in one of those 362
// copies silently opens an auth bypass — this is the single audit point going forward.
// P2 migrates only the routes this sprint's fixes touched; the rest are a tracked P3
// mechanical-migration list (SECURITY-P2-REPORT.md) — this file is additive, no existing
// local getBid() was deleted by this sprint unless that specific route was already being edited.
import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * ROLE-WALL (M91) — the roles a login may open the owner's pages with. Aria only ever links a login as one of these, but a manager changed to cashier
 * on the till's staff page kept their login and nearly every page. Cashiers work the till with a PIN, which this does not touch.
 */
export const OWNER_PAGE_ROLES = ['owner', 'manager'] as const

/** True only when the user owns the business, or is an owner or manager of it on the team who has not been switched off.
 * SHOP-WALL (2 Jan 2027) — removing someone from the team sets is_active to false, and this never looked: a removed manager with a login still got in. Fails closed on any error. */
export async function userCanUseBusiness(userId: string, businessId: string): Promise<boolean> {
  const { data: owned, error: ownErr } = await supabaseAdmin
    .from('businesses').select('id').eq('id', businessId).eq('user_id', userId).maybeSingle()
  if (ownErr) return false
  if (owned) return true
  const { data: pu, error: puErr } = await supabaseAdmin
    .from('pos_users').select('id').eq('business_id', businessId).eq('is_active', true).in('role', [...OWNER_PAGE_ROLES])
    .or(`user_id.eq.${userId},auth_user_id.eq.${userId}`).limit(1).maybeSingle()
  if (puErr) return false
  return !!pu
}

export async function getBid(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  userId: string,
): Promise<string | null> {
  // SPEED-1 — the active row and the owner's oldest business are read TOGETHER. For an owner whose
  // active business IS their oldest (every single-business owner) that one round trip is the whole
  // answer: the oldest row is already "owned by this user and active". Only a different active row
  // needs the ownership check, which is unchanged.
  const [{ data: active }, { data: oldest }] = await Promise.all([
    supabase
      .from('user_active_business')
      .select('business_id')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('businesses')
      .select('id')
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
  ])
  // SECURITY (LIVE-REPAIR-5, 18 Dec 2026) — user_active_business is written from the browser and its
  // RLS only checks user_id, so a signed-in user can point it at ANY business_id. Never trust the row
  // on its own: it must be a business this user owns, or one they are a POS user of.
  if (active?.business_id && active.business_id !== oldest?.id) {
    const bid = active.business_id as string
    if (await userCanUseBusiness(userId, bid)) return bid
  }
  return oldest?.id ?? null
}
