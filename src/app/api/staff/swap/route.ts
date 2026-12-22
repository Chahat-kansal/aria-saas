export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { createRequest } from '@/lib/staff/shift-requests-store'
import { z } from 'zod'
import { validateOptionalBody, zId } from '@/lib/api/validate'

// TEAM-1 — kept as an address; it now makes the same request the staff app makes (shift_swaps). It used to insert
// staff_leave.leave_type = 'swap', which that table's CHECK refuses, so every swap failed.
const SwapBody = z.object({
  shift_id: zId.nullish(),
  their_shift_id: zId.nullish(),
  swap_with_staff_id: zId.nullish(),
  shift_date: z.string().nullish(),
  notes: z.string().nullish(),
}).passthrough()

async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateOptionalBody(req, SwapBody)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (!b.shift_id) return NextResponse.json({ error: 'shift_id required' }, { status: 400 })
  const r = await createRequest(me.business_id, me.staff_member_id, {
    kind: b.their_shift_id ? 'swap' : 'offer', shift_id: String(b.shift_id), their_shift_id: b.their_shift_id ? String(b.their_shift_id) : null,
    target_id: b.swap_with_staff_id ? String(b.swap_with_staff_id) : null, message: b.notes ?? null,
  })
  return r.ok ? NextResponse.json({ ok: true, id: r.id }, { status: 201 }) : NextResponse.json({ error: r.error }, { status: r.status })
}

export const POST = withErrorCapture('staff/swap', _POST)
