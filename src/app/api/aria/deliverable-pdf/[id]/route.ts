export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { resolveDeliverableBusinessId, signDeliverablePdfUrl } from '@/lib/aria/deliverable-pdf'

// OUTPUT-URGENT-1 ITEM 1 — the ONLY way to open a deliverable PDF. The stored pdf_url points here.
// The signed-in user's own business is resolved server-side (never from the request), the row must
// belong to it, and only then is the browser redirected to a 60-second signed storage URL.
// A row of another business answers 404, not 403, so ids cannot be probed.

const NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })

  const bid = await resolveDeliverableBusinessId(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 404, headers: NO_STORE })

  const outputId = String(params?.id ?? '')
  if (!outputId) return NextResponse.json({ error: 'id required' }, { status: 400, headers: NO_STORE })

  try {
    const url = await signDeliverablePdfUrl(outputId, bid)
    if (!url) return NextResponse.json({ error: 'PDF not found' }, { status: 404, headers: NO_STORE })
    const res = NextResponse.redirect(url, 302)
    res.headers.set('Cache-Control', 'private, no-store')
    return res
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
