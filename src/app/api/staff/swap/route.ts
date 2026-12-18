export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zId } from '@/lib/api/validate'

// M21 — a shift-swap request. The handler keeps its own 'shift_date required'.
const SwapBody = z.object({
  swap_with_staff_id: zId.nullish(),
  shift_date: z.string().nullish(),
  notes: z.string().nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: sm } = await supabase.from('staff_members')
    .select('id,business_id').eq('user_id', user.id).maybeSingle()
  if (!sm) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, SwapBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const shiftDate = body.shift_date ? String(body.shift_date) : null
  if (!shiftDate) return NextResponse.json({ error: 'shift_date required' }, { status: 400 })

  const { data, error } = await supabase.from('staff_leave').insert({
    business_id: String(sm.business_id),
    staff_id: String(sm.id),
    leave_type: 'swap',
    start_date: shiftDate,
    end_date: shiftDate,
    days_taken: 0,
    swap_with_staff_id: body.swap_with_staff_id ? String(body.swap_with_staff_id) : null,
    swap_shift_date: shiftDate,
    swap_type: 'swap',
    status: 'pending',
    notes: body.notes ? String(body.notes) : null,
  }).select('id').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, id: (data as { id: string }).id }, { status: 201 })
}

export const POST = withErrorCapture('staff/swap', _POST)
