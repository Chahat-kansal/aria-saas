export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { verifyManagerToken } from '@/lib/pos/manager-token'
import { writeAuditLog, tillStaffId } from '@/lib/pos/check-permission'
import { withErrorCapture } from '@/lib/api/with-error-capture'

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { manager_token, amount, reason_code, reason_note, payment_method, pos_user_id } = await req.json()
  const managerId = manager_token ? verifyManagerToken(manager_token) : null
  if (!managerId) return NextResponse.json({ error: 'Valid manager PIN required' }, { status: 403 })
  if (!amount || amount <= 0) return NextResponse.json({ error: 'Amount required' }, { status: 400 })

  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', user.id).maybeSingle()
  const bid = active?.business_id ?? null
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  // BUGFIX-POS-4 FIX 5 — error-check the unlinked-refund insert (previously returned ok:true with a null id).
  const { data: refundSale, error: refundErr } = await supabase.from('pos_sales').insert({
    business_id: bid,
    total_amount: -(Math.abs(amount)),
    payment_method: payment_method ?? 'cash',
    // FIX-REFUND-STATUS-1 — was 'refund'. pos_sales_status_check permits
    // pending|draft|open|partial_paid|completed|voided|refunded — NOT 'refund' — so this insert
    // violated the constraint and the route returned 500 'Refund could not be recorded' every time.
    // Refunds have never been recordable through this path: zero 'refund' rows have ever existed.
    status: 'refunded',
    notes: reason_note ? `Unlinked refund: ${reason_note}` : 'Unlinked refund',
  }).select('id').single()
  if (refundErr || !refundSale) return NextResponse.json({ error: refundErr?.message ?? 'Refund could not be recorded' }, { status: 500 })

  // SCAM-FIX-1 P6 — shared admin-client writer (the session insert was RLS-rejected, 42501).
  await writeAuditLog(supabase, {
    business_id: bid, action: 'refund', reason_code: reason_code ?? 'other',
    reason_note: `Unlinked refund${reason_note ? ': ' + reason_note : ''}`,
    amount, performed_by: user.id, manager_approved_by: managerId,
    pos_user_id: await tillStaffId(supabase, bid, pos_user_id),
  })

  return NextResponse.json({ ok: true, refund_sale_id: refundSale?.id })
}

export const POST = withErrorCapture('pos/refund-unlinked', _POST)