export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { writeAuditLog } from '@/lib/pos/check-permission'

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const { business_id, manager_pin, action, context } = body
  if (!business_id || !manager_pin || !action) {
    return NextResponse.json({ error: 'business_id, manager_pin, and action required' }, { status: 400 })
  }

  // SECURITY: ownership verified
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // Find active manager/admin with matching manager_pin
  const { data: managers } = await supabaseAdmin
    .from('pos_users')
    .select('id, name, role, permissions, manager_pin')
    .eq('business_id', business_id)
    .eq('is_active', true)
    .in('role', ['owner', 'manager'])

  const approver = managers?.find(m =>
    m.manager_pin === manager_pin &&
    (m.permissions?.can_unlock_functions === true || m.role === 'owner')
  )

  if (!approver) {
    return NextResponse.json({ error: 'Invalid manager PIN or insufficient permissions' }, { status: 403 })
  }

  // SCAM-FIX-1 P6 — performed_by / manager_approved_by are UUID columns; this wrote the approver's
  // NAME into both (invalid uuid → insert rejected) and never read the error. Ids now, name kept in
  // metadata, through the shared writer (admin client, error read).
  await writeAuditLog(supabaseAdmin, {
    business_id,
    action: String(action),
    reason_code: 'manager_override',
    reason_note: context ?? null,
    performed_by: user.id,
    manager_approved_by: approver.id,
    pos_user_id: approver.id,
    metadata: { approver_name: approver.name },
  })

  return NextResponse.json({ approved: true, approver_name: approver.name, approver_id: approver.id })
}

export const POST = withErrorCapture('pos/manager-override', _POST)
