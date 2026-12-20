import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { verifyBusinessAccess } from '@/lib/auth/verify-business-access'

/**
 * PARITY-14+15 P1 — the owner-app door every new phone route uses: a signed-in user, and the
 * business_id they name must be one they own or are a linked member of (verifyBusinessAccess —
 * fails closed). The id is then the only business any query in the route touches.
 */
export async function ownerRouteContext(businessId: string | null | undefined): Promise<
  { ok: true; userId: string; businessId: string } | { ok: false; res: NextResponse }
> {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const denied = await verifyBusinessAccess(user.id, businessId)
  if (denied) return { ok: false, res: denied }
  return { ok: true, userId: user.id, businessId: String(businessId) }
}
