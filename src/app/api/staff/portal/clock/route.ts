export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { clockState, runClock, type ClockAction } from '@/lib/staff/time-clock'
import { z } from 'zod'
import { validateBody, zNumeric } from '@/lib/api/validate'

// TEAM-1 — the staff member's own clock. The time is the server's, never the phone's. No location and no photo is taken.
const ClockBody = z.object({
  action: z.enum(['in', 'break_start', 'break_end', 'out', 'missed_out']),
  break_minutes: zNumeric.nullish(),
  finished_at: z.string().nullish(),
}).passthrough()

async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, ClockBody)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  const act: ClockAction = b.action === 'missed_out' ? { action: 'missed_out', finished_at: String(b.finished_at ?? ''), break_minutes: Number(b.break_minutes) || 0 }
    : b.action === 'out' ? { action: 'out', break_minutes: Number(b.break_minutes) || 0 } : { action: b.action }
  const r = await runClock({ business_id: me.business_id, staff_member_id: me.staff_member_id }, act)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, state: clockState(r.row, new Date().toISOString()), clock_in: r.row.clock_in, clock_out: r.row.clock_out, break_minutes: r.row.break_minutes })
}

export const POST = withErrorCapture('staff/portal/clock', _POST)
