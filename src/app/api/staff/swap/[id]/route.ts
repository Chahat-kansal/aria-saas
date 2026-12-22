export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { getBid } from '@/lib/auth/get-bid'
import { decideRequest } from '@/lib/staff/shift-requests-store'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — an approve/decline decision. The handler keeps its own 'status must be approved or declined'.
const SwapDecisionBody = z.object({
  status: z.string().nullish(),
}).passthrough()

// TEAM-1 — the owner's yes or no to a swap, an offered shift or a claim on an open one. Yes moves the roster in the same step.
async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const parsed = await validateOptionalBody(req, SwapDecisionBody)
  if ('error' in parsed) return parsed.error
  const status = String(parsed.data.status ?? '')
  if (!['approved', 'declined'].includes(status)) {
    return NextResponse.json({ error: 'status must be approved or declined' }, { status: 400 })
  }
  const r = await decideRequest(bid, params.id, status === 'approved')
  return r.ok ? NextResponse.json({ ok: true, published: r.published ?? null }) : NextResponse.json({ error: r.error }, { status: r.status })
}

export const PATCH = withErrorCapture('staff/swap/[id]', _PATCH)
