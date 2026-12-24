export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'

type Ctx = { params: Promise<{ id: string }> | { id: string } }

async function _POST(req: Request, ctx: Ctx) {
  const { id } = 'then' in ctx.params ? await ctx.params : ctx.params
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { merge_split_id } = await req.json()
  if (!merge_split_id) return NextResponse.json({ error: 'merge_split_id required' }, { status: 400 })

  const [{ data: target }, { data: source }] = await Promise.all([
    supabase.from('pos_sale_splits').select('*').eq('id', id).maybeSingle(),
    supabase.from('pos_sale_splits').select('*').eq('id', merge_split_id).maybeSingle(),
  ])
  if (!target || !source) return NextResponse.json({ error: 'Split not found' }, { status: 404 })

  // Ownership: both splits must belong to user's business
  if (target.business_id !== source.business_id) return NextResponse.json({ error: 'Cannot combine across businesses' }, { status: 400 })
  const { data: bizCheck } = await supabase.from('businesses').select('id').eq('id', target.business_id).eq('user_id', user.id).maybeSingle()
  if (!bizCheck) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (source.status === 'paid' || target.status === 'paid') return NextResponse.json({ error: 'Cannot combine paid splits' }, { status: 400 })

  // Merge source into target
  must(await supabase.from('pos_sale_splits').update({
    subtotal: (target.subtotal ?? 0) + (source.subtotal ?? 0),
    tax_amount: (target.tax_amount ?? 0) + (source.tax_amount ?? 0),
    tip_amount: (target.tip_amount ?? 0) + (source.tip_amount ?? 0),
    total_amount: (target.total_amount ?? 0) + (source.total_amount ?? 0),
    person_label: `${target.person_label} + ${source.person_label}`,
  }).eq('id', id), 'pos_sale_splits update')

  // Move items and payments from source to target
  const [itemsMoveErr, paymentsMoveErr] = await Promise.all([
    supabase.from('pos_split_items').update({ split_id: id }).eq('split_id', merge_split_id).then(r => r.error),
    supabase.from('pos_split_payments').update({ split_id: id }).eq('split_id', merge_split_id).then(r => r.error),
  ])
  if (itemsMoveErr) console.error('[splits/combine] items move failed:', itemsMoveErr.message)
  if (paymentsMoveErr) console.error('[splits/combine] payments move failed:', paymentsMoveErr.message)

  // Void the merged-away split
  must(await supabase.from('pos_sale_splits').update({ status: 'voided' }).eq('id', merge_split_id), 'pos_sale_splits update')

  return NextResponse.json({ ok: true })
}

export const POST = withErrorCapture('pos/splits/[id]/combine', _POST)