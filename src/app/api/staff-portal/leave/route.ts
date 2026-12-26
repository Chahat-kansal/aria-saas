export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadLeaveBalances } from '@/lib/staff/leave-balance'
import { leaveToShown } from '@/lib/staff/leave-status'
import { askForLeave } from '@/lib/staff/leave-ask'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalSession } from '@/lib/staff-portal/session'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 B6 — a staff member requests leave from the staff portal. The handler keeps its own 400.
const LeaveBody = z.object({
  leave_type: z.string().nullish(), start_date: z.string().nullish(), end_date: z.string().nullish(), notes: z.string().nullish(),
}).passthrough()

async function _GET(req: Request) {
  const identity = await resolvePortalSession(req)
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [leaveReq, balances] = await Promise.all([
    supabaseAdmin.from('staff_leave')
      .select('id, leave_type, start_date, end_date, days_taken, status, notes, created_at')
      .eq('staff_id', identity.staff_member_id)
      .order('created_at', { ascending: false }).limit(20),
    loadLeaveBalances(identity.business_id, identity.staff_member_id),
  ])
  if (leaveReq.error) return NextResponse.json({ error: leaveReq.error.message }, { status: 500 })

  return NextResponse.json({ leave: (leaveReq.data ?? []).map(leaveToShown), balances })
}

async function _POST(req: Request) {
  const identity = await resolvePortalSession(req)
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bodyParse = await validateOptionalBody(req, LeaveBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data
  // TEAM-8 — the same request as the staff app makes: counted, checked and refused the same way.
  const r = await askForLeave({ business_id: identity.business_id, staff_member_id: identity.staff_member_id }, body)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ leave: r.leave }, { status: 201 })
}

export const GET = withErrorCapture('staff-portal/leave', _GET)
export const POST = withErrorCapture('staff-portal/leave', _POST)
