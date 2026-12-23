export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { isOpen, NOT_HERE } from '@/lib/pos/open-bill-kind'

type Ctx = { params: Promise<{ sale_id: string }> | { sale_id: string } }

async function _POST(_req: Request, ctx: Ctx) {
  const { sale_id } = 'then' in ctx.params ? await ctx.params : ctx.params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: sale, error: readErr } = await supabase.from('pos_sales').select('id, status, business_id, source').eq('id', sale_id).maybeSingle()
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
  if (!sale) return NextResponse.json({ error: 'Sale not found' }, { status: 404 })
  if (isOpen(sale)) return NextResponse.json({ error: NOT_HERE }, { status: 409 })
  if (sale.status !== 'draft') return NextResponse.json({ error: 'Only drafts can be voided this way' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', sale.business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // Once anyone has paid a share there is money to give back first.
  const { data: taken, error: takenErr } = await supabase.from('pos_split_payments').select('id').eq('sale_id', sale_id).limit(1)
  if (takenErr) return NextResponse.json({ error: takenErr.message }, { status: 500 })
  if (taken?.length) return NextResponse.json({ error: 'A share of this bill is already paid. Refund it before cancelling.' }, { status: 409 })

  // POS-1 — a cancelled bill is kept, marked voided. It used to be deleted, which the database refuses
  // (no_hard_delete_pos_sales), so nothing happened and it stayed a draft; and a record must not vanish.
  const { data: gone, error } = await supabase.from('pos_sales')
    .update({ status: 'voided', void_reason: 'Split bill cancelled', last_edited_at: new Date().toISOString(), last_edited_by: user.id })
    .eq('id', sale_id).eq('status', 'draft').select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!gone?.length) return NextResponse.json({ error: 'This bill was changed just now. Open it again.' }, { status: 409 })

  return NextResponse.json({ sale_id, voided: true, deleted: true })
}

export const POST = withErrorCapture('pos/sales/draft/void', _POST)