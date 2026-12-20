// BRAIN-8 — who is asking, for the artifact routes. The signed-in user's business is resolved
// SERVER-SIDE with the same resolver the deliverable PDF and sandbox-output routes use (one resolver,
// not a new one — failure pattern #4); the request never names a business. Everything below that
// reads or writes an artifact is scoped `.eq('business_id', bid)`, so another business's ids are 404.

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { resolveDeliverableBusinessId } from '@/lib/aria/deliverable-pdf'

export const NO_STORE = { 'Cache-Control': 'private, no-store' }

export type ArtifactCaller = { ok: true; userId: string; bid: string } | { ok: false; res: NextResponse }

export async function artifactCaller(): Promise<ArtifactCaller> {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, res: NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE }) }
  try {
    const bid = await resolveDeliverableBusinessId(supabase, user.id)
    if (!bid) return { ok: false, res: NextResponse.json({ error: 'No business found' }, { status: 404, headers: NO_STORE }) }
    return { ok: true, userId: user.id, bid }
  } catch (e) {
    return { ok: false, res: NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE }) }
  }
}
