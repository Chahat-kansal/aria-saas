export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { sendStaffInvite } from '@/lib/staff/invites'
import { getBid } from '@/lib/auth/get-bid'
import { z } from 'zod'
import { validateOptionalBody, zId } from '@/lib/api/validate'

// M21 — the staff member to invite, and an optional email override. The handler keeps its own messages.
const StaffInviteBody = z.object({
  staff_member_id: zId.nullish(),
  email: z.string().nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const parsed = await validateOptionalBody(req, StaffInviteBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const staff_member_id = String(body.staff_member_id ?? '').trim()
  if (!staff_member_id) return NextResponse.json({ error: 'staff_member_id required' }, { status: 400 })

  const { data: member } = await supabase.from('staff_members')
    .select('id, personal_email, work_email, business_id')
    .eq('id', staff_member_id).eq('business_id', bid).maybeSingle()
  if (!member) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })

  const email = String(body.email ?? member.work_email ?? member.personal_email ?? '').trim()
  if (!email) return NextResponse.json({ error: 'No email on file — add an email address first' }, { status: 400 })

  const result = await sendStaffInvite(bid, staff_member_id, email, user.id)
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 })
  return NextResponse.json({ ok: true, email })
}

export const POST = withErrorCapture('staff/invite', _POST)
