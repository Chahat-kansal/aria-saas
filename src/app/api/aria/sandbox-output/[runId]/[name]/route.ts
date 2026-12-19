export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { resolveDeliverableBusinessId } from '@/lib/aria/deliverable-pdf'
import { isSandboxEnabled, isUuid } from '@/lib/sandbox/config'
import { isServableOutputName, signSandboxOutputUrl } from '@/lib/sandbox/storage'

// BRAIN-7 PHASE 3 — the ONLY way to open a sandbox output. Same pattern as
// /api/aria/deliverable-pdf/[id]: the signed-in user's own business is resolved server-side (never
// from the request), the object path is built under THAT business's prefix, and only then is the
// browser redirected to a 60-second signed storage URL. Anything not found — including another
// business's run id — answers 404, so ids cannot be probed. Inert (404) unless ARIA_SANDBOX=1.

const NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function GET(_req: Request, { params }: { params: { runId: string; name: string } }) {
  if (!isSandboxEnabled()) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })

  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })

  const runId = String(params?.runId ?? '')
  const name = String(params?.name ?? '')
  if (!isUuid(runId) || !isServableOutputName(name)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
  }

  try {
    const bid = await resolveDeliverableBusinessId(supabase, user.id)
    if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 404, headers: NO_STORE })
    const url = await signSandboxOutputUrl(bid, runId, name)
    if (!url) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    const res = NextResponse.redirect(url, 302)
    res.headers.set('Cache-Control', 'private, no-store')
    return res
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
