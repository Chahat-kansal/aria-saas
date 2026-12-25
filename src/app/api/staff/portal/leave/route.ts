export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { loadLeaveBalances } from '@/lib/staff/leave-balance'
import { leaveToShown } from '@/lib/staff/leave-status'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — a staff member's own leave request. The handler keeps its own 'start_date and end_date required'.
const PortalLeaveBody = z.object({
  leave_type: z.string().nullish(),
  start_date: z.string().nullish(),
  end_date: z.string().nullish(),
  notes: z.string().nullish(),
}).passthrough()

async function _GET(_req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServerSupabaseClient()
  const [leaveQ, balances] = await Promise.all([
    supabase.from('staff_leave')
      .select('id,leave_type,start_date,end_date,days_taken,status,notes,created_at')
      .eq('staff_id', identity.staff_member_id)
      .order('created_at', { ascending: false }).limit(50),
    loadLeaveBalances(identity.business_id, identity.staff_member_id),
  ])

  // TEAM-8 — an unread list is an error, never an empty one.
  if (leaveQ.error) return NextResponse.json({ error: leaveQ.error.message }, { status: 500 })
  return NextResponse.json({ leave: (leaveQ.data ?? []).map(leaveToShown), balances })
}

async function _POST(req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, PortalLeaveBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const startDate = String(body.start_date ?? '')
  const endDate = String(body.end_date ?? '')
  if (!startDate || !endDate) {
    return NextResponse.json({ error: 'start_date and end_date required' }, { status: 400 })
  }

  const leaveType = String(body.leave_type ?? 'annual')
  const notes = body.notes ? String(body.notes).slice(0, 500) : null
  if (endDate < startDate) return NextResponse.json({ error: 'The last day has to be on or after the first day.' }, { status: 400 })
  const daysTaken = Math.max(1,
    Math.round((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86400_000) + 1
  )

  // Check balance
  const balances = await loadLeaveBalances(identity.business_id, identity.staff_member_id)
  const balance = balances.find(b => b.leave_type === (leaveType === 'personal' ? 'sick' : leaveType))
  if (balance && balance.remaining_days < daysTaken) {
    return NextResponse.json({
      error: `Insufficient ${leaveType} leave. Available: ${balance.remaining_days}d, requested: ${daysTaken}d.`
    }, { status: 400 })
  }

  const supabase = createServerSupabaseClient()
  const { data, error } = await supabase.from('staff_leave').insert({
    business_id: identity.business_id,
    staff_id: identity.staff_member_id,
    leave_type: leaveType,
    start_date: startDate,
    end_date: endDate,
    days_taken: daysTaken,
    status: 'pending',
    notes,
  }).select('id,leave_type,start_date,end_date,days_taken,status').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ leave: data }, { status: 201 })
}

export const GET = withErrorCapture('staff/portal/leave', _GET)
export const POST = withErrorCapture('staff/portal/leave', _POST)
