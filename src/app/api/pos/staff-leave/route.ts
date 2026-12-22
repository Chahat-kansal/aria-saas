export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { leaveToShown, leaveToStored } from '@/lib/staff/leave-status'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional(), status: z.string().optional() }).passthrough()

// M21 — a new leave request. The handler keeps its own 'required' message.
const LeaveCreateBody = z.object({
  staff_id: zId.nullish(),
  staff_name: z.string().nullish(),
  leave_type: z.string().nullish(),
  start_date: z.string().nullish(),
  end_date: z.string().nullish(),
  notes: z.string().nullish(),
}).passthrough()

// M21 — a leave status change or note edit.
const LeaveUpdateBody = z.object({
  status: z.string().nullish(),
  notes: z.string().nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ leave: [] })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const status = searchParams.get('status')

  let q = supabaseAdmin
    .from('staff_leave')
    .select('id, staff_id, staff_name, leave_type, start_date, end_date, notes, status, created_at')
    .eq('business_id', bid)
    .order('start_date', { ascending: false })
    .limit(100)
  if (status) q = q.eq('status', leaveToStored(status))

  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ leave: (data ?? []).map(leaveToShown) })
}

async function _POST(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, LeaveCreateBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { staff_id, staff_name, leave_type, start_date, end_date, notes } = body
  if (!leave_type || !start_date || !end_date) {
    return NextResponse.json({ error: 'leave_type, start_date, end_date required' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin.from('staff_leave').insert({
    business_id: bid,
    staff_id: staff_id ?? null,
    staff_name: staff_name ?? null,
    leave_type,
    start_date,
    end_date,
    notes: notes ?? null,
    status: 'pending',
  }).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ leave: data })
}

async function _PATCH(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const parsed = await validateBody(req, LeaveUpdateBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const update: Record<string, unknown> = {}
  if (body.status) {
    update.status = leaveToStored(body.status)
    if (body.status === 'approved') update.approved_at = new Date().toISOString()
  }
  if (body.notes !== undefined) update.notes = body.notes

  const { error } = await supabaseAdmin.from('staff_leave').update(update).eq('id', id).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('pos/staff-leave', _GET)
export const POST = withBusinessContext('pos/staff-leave', _POST)
export const PATCH = withBusinessContext('pos/staff-leave', _PATCH)
