export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { verifyManagerToken } from '@/lib/pos/manager-token'
import { writeAuditLog, tillStaffId } from '@/lib/pos/check-permission'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { voidSale } from '@/lib/pos/void-sale'

type Params = { params: Promise<{ id: string }> }

async function _POST(req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { manager_token, reason_code, reason_note, pos_user_id } = await req.json()

  const managerId = manager_token ? verifyManagerToken(manager_token) : null
  if (!managerId) return NextResponse.json({ error: 'Valid manager PIN required' }, { status: 403 })

  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', user.id).maybeSingle()
  const { data: biz } = await supabase.from('businesses').select('id,industry').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  const bid = active?.business_id ?? biz?.id ?? null
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const { data: sale } = await supabase.from('pos_sales').select('*').eq('id', id).eq('business_id', bid).maybeSingle()
  if (!sale) return NextResponse.json({ error: 'Sale not found' }, { status: 404 })
  if (sale.status === 'voided') return NextResponse.json({ error: 'Sale already voided' }, { status: 400 })

  // void_reason feeds the log_sale_void trigger → deletion_audit_log.reason. Use the cashier's
  // free-text note, falling back to the reason code; nullable so legacy/empty voids still succeed.
  const voided = await voidSale(supabase, { businessId: bid, sale, userId: user.id, reason: reason_note || reason_code || null, writtenBy: 'pos/sales/[id]/void' })
  if (!voided.ok) return NextResponse.json({ error: voided.error }, { status: voided.status })

  // SCAM-FIX-1 P6 — shared admin-client writer (the session insert was RLS-rejected, 42501).
  await writeAuditLog(supabase, {
    business_id: bid, action: 'void', reason_code: reason_code ?? 'other',
    reason_note, amount: sale.total_amount, sale_id: id,
    performed_by: user.id, manager_approved_by: managerId,
    pos_user_id: await tillStaffId(supabase, bid, pos_user_id),
  })

  return NextResponse.json({ ok: true, ...(voided.warnings.length ? { warnings: voided.warnings } : {}) })
}

export const POST = withErrorCapture('pos/sales/[id]/void', _POST)