export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-8 (bar 13) — what a leave request would use, before it is sent. Reads only, and only about the person signed in. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { previewLeave } from '@/lib/staff/leave-ask'

const Query = z.object({ type: z.string().optional(), from: z.string().optional(), to: z.string().optional(), part_from: z.string().optional(), part_to: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const d = q.data, r = await previewLeave(me, { leave_type: d.type, start_date: d.from, end_date: d.to, part_from: d.part_from, part_to: d.part_to })
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const GET = withErrorCapture('staff/portal/leave/preview', _GET)
